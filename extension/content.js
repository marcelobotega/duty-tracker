(() => {
  const HOST_ID = 'duty-tracker-myhr-host';
  const STORAGE_KEY_HIDE_NATIVE = 'dutyTrackerHideNative';
  const SESSION_KEY_ROW_CACHE = 'dutyTrackerMyhrRowCache_v1';

  const PLAN_STANDBY = 'NL Allowances - Standby allowance';
  const PLAN_OVERTIME = 'NL Overtime Hours';

  let bridgeSeq = 0;
  const bridgePending = new Map();

  // True only inside the real extension page. Node unit tests set
  // globalThis.__DT_MYHR_TEST_MODE__ so importing this file never boots the UI.
  function isBrowserRuntime() {
    return (
      typeof document !== 'undefined' &&
      typeof window !== 'undefined' &&
      !globalThis.__DT_MYHR_TEST_MODE__
    );
  }

  function installBridgeListener() {
    if (typeof window === 'undefined') return;
    window.addEventListener('message', (event) => {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.source !== 'duty-tracker-adf') return;
      const resolver = bridgePending.get(data.id);
      if (resolver) {
        bridgePending.delete(data.id);
        resolver(Boolean(data.synced));
      }
    });
  }

  if (isBrowserRuntime()) {
    installBridgeListener();
  }

  function checkAdfSynced() {
    return new Promise((resolve) => {
      const id = ++bridgeSeq;
      const timer = setTimeout(() => {
        bridgePending.delete(id);
        resolve(true);
      }, 1500);
      bridgePending.set(id, (synced) => {
        clearTimeout(timer);
        resolve(synced);
      });
      window.postMessage(
        { source: 'duty-tracker-ext', type: 'CHECK_ADF_SYNC', id },
        window.location.origin
      );
    });
  }

  const STOP_ABORT = 'STOP_ABORT';
  let abortRequested = false;
  let stopChecksEnabled = true;

  function createStopAbort() {
    const err = new Error('Stopped by user');
    err.name = STOP_ABORT;
    return err;
  }

  function isStopAbort(err) {
    return Boolean(err) && err.name === STOP_ABORT;
  }

  function throwIfAborted() {
    if (!stopChecksEnabled || !abortRequested) return;
    throw createStopAbort();
  }

  // Abort-aware sleep: short chunks so Stop takes effect within ~120ms.
  async function sleep(ms) {
    const end = Date.now() + ms;
    for (;;) {
      throwIfAborted();
      const remaining = end - Date.now();
      if (remaining <= 0) return;
      await new Promise((r) => setTimeout(r, Math.min(120, remaining)));
    }
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function clickElement(el) {
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
    el.click();
  }

  async function waitForAdfSync(timeoutMs = 15000) {
    const start = Date.now();
    await sleep(120);
    let consecutiveSynced = 0;
    while (Date.now() - start < timeoutMs) {
      throwIfAborted();
      const synced = await checkAdfSynced();
      if (synced) {
        consecutiveSynced += 1;
        if (consecutiveSynced >= 2) return true;
      } else {
        consecutiveSynced = 0;
      }
      await sleep(150);
    }
    throw new Error('Timed out waiting for Oracle ADF to finish syncing with server');
  }

  async function waitForElement(finder, { timeoutMs = 12000, visible = true, label = 'element' } = {}) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      throwIfAborted();
      const el = finder();
      if (el && (!visible || isVisible(el))) {
        return el;
      }
      await sleep(120);
    }
    throw new Error(`Timed out waiting for ${label}`);
  }

  async function waitForElementGone(finder, { timeoutMs = 12000, label = 'dialog' } = {}) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      throwIfAborted();
      const el = finder();
      if (!el || !isVisible(el)) {
        return true;
      }
      await sleep(150);
    }
    throw new Error(`Timed out waiting for ${label} to close`);
  }

  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/[\u2013\u2014-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isoToMyhrDate(isoDate) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate || '').trim());
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
    const dmy = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(isoDate || '').trim());
    if (dmy) return String(isoDate).trim();
    return String(isoDate || '').trim();
  }

  function myhrDateToIso(myhrDate) {
    const dmy = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(myhrDate || '').trim());
    if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(myhrDate || '').trim());
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    return '';
  }

  function weekdayFromDate(dateStr) {
    const iso = myhrDateToIso(dateStr);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return '';
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.toLocaleDateString('en-GB', { weekday: 'short' });
  }

  function formatHours(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return String(val || '0.00');
    return num.toFixed(2);
  }

  function allowanceOptionLabel(pct) {
    const n = Number(pct);
    if (n === 100) return 'Extra Hours 100%';
    return `Hours overtime all ${n}%`;
  }

  function classifyRowKind(plan, option) {
    const p = normalizeText(plan);
    const o = normalizeText(option);
    if (p.includes('standby')) return 'standby';
    if (p.includes('overtime')) {
      return o.includes('%') || o.includes('extra hours') ? 'allowance' : 'overtime';
    }
    return 'other';
  }

  function loadRowCache() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY_ROW_CACHE);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function saveRowCache(cache) {
    try {
      sessionStorage.setItem(SESSION_KEY_ROW_CACHE, JSON.stringify(cache));
    } catch {
      // ignore storage quota errors
    }
  }

  function readNativeMyhrRows(rowCache) {
    const db = document.querySelector('[id$=":AT3:_ATp:table3::db"]');
    if (!db) return [];
    return Array.from(db.querySelectorAll('tr[_afrrk]')).map((tr) => {
      const afrrk = tr.getAttribute('_afrrk');
      const cells = Array.from(tr.children).map((td) => td.innerText.replace(/\s+/g, ' ').trim());
      const plan = cells[0] || '';
      const option = cells[1] || '';
      const startDate = cells[2] || '';
      const rawValue = cells[4] || '';
      const frequency = cells[6] || '';
      const status = cells[7] || '';
      const kind = classifyRowKind(plan, option);
      const cached = rowCache[afrrk] || null;

      let dutyDate = cached?.dutyDate || '';
      let hours = cached?.hours || '';

      // Best-effort inference from MyHR's quirky Value column when not yet cached
      if (!dutyDate && /^\d{4}-\d{2}-\d{2}$/.test(rawValue)) {
        dutyDate = isoToMyhrDate(rawValue);
      }
      if (!hours && kind === 'standby' && rawValue !== '' && !Number.isNaN(Number(rawValue))) {
        hours = formatHours(rawValue);
      }

      const editLink = tr.querySelector('[id$=":cil1"]');
      const deleteLink = tr.querySelector('[id$=":cil4"]');

      return {
        afrrk,
        plan,
        option,
        kind,
        startDate,
        rawValue,
        dutyDate,
        dayLabel: dutyDate ? weekdayFromDate(dutyDate) : '',
        hours,
        frequency,
        status,
        hasEdit: Boolean(editLink),
        hasDelete: Boolean(deleteLink),
        needsInspect: status === 'New' && (!dutyDate || !hours),
      };
    });
  }

  function getNativeRowKeys() {
    const db = document.querySelector('[id$=":AT3:_ATp:table3::db"]');
    if (!db) return new Set();
    return new Set(
      Array.from(db.querySelectorAll('tr[_afrrk]')).map((tr) => tr.getAttribute('_afrrk'))
    );
  }

  function reportToRows(data) {
    if (Array.isArray(data)) {
      return data.map((item, idx) => {
        const plan = item.plan || PLAN_STANDBY;
        const optionLabel = item.option || item.optionLabel || '';
        return {
          id: `custom-${idx}`,
          kind: classifyRowKind(plan, optionLabel),
          date: item.date || '',
          myhrDate: isoToMyhrDate(item.date || item.myhrDate || ''),
          dayLabel: item.dayLabel || weekdayFromDate(item.date || ''),
          plan,
          optionLabel,
          rateType: item.rateType || null,
          isAllowanceEntry: Boolean(item.isAllowanceEntry),
          allowancePercentage: item.allowancePercentage ?? null,
          hours: formatHours(item.hours),
          capped: Boolean(item.capped),
          selected: true,
          status: 'pending',
          error: null,
        };
      });
    }

    const rows = [];
    const standbyLines = Array.isArray(data?.standbyLines) ? data.standbyLines : [];
    const overtimeLines = Array.isArray(data?.overtimeLines) ? data.overtimeLines : [];

    standbyLines.forEach((line, idx) => {
      const isSundayHoliday = line.rateType === 'SUNDAY_HOLIDAY';
      rows.push({
        id: `standby-${idx}-${line.date}`,
        kind: 'standby',
        date: line.date,
        myhrDate: isoToMyhrDate(line.date),
        dayLabel: line.dayLabel ? line.dayLabel.slice(0, 3) : weekdayFromDate(line.date),
        plan: PLAN_STANDBY,
        optionLabel: isSundayHoliday ? 'Sunday (holiday)' : 'Monday - Saturday',
        rateType: line.rateType,
        isAllowanceEntry: false,
        allowancePercentage: null,
        hours: formatHours(line.hours),
        capped: Boolean(line.capped),
        selected: true,
        status: 'pending',
        error: null,
      });
    });

    overtimeLines.forEach((line, idx) => {
      const pct = line.allowancePercentage != null ? Number(line.allowancePercentage) : null;
      const isAllowance = Boolean(line.isAllowanceEntry && pct != null);
      rows.push({
        id: `overtime-${idx}-${line.date}-${isAllowance ? pct : 'base'}`,
        kind: isAllowance ? 'allowance' : 'overtime',
        date: line.date,
        myhrDate: isoToMyhrDate(line.date),
        dayLabel: weekdayFromDate(line.date),
        plan: PLAN_OVERTIME,
        optionLabel: isAllowance ? allowanceOptionLabel(pct) : 'Overtime hours',
        rateType: null,
        isAllowanceEntry: isAllowance,
        allowancePercentage: pct,
        hours: formatHours(line.hours),
        capped: false,
        selected: true,
        status: 'pending',
        error: null,
      });
    });

    return rows;
  }

  // Row filtering and status counting. Pure helpers so they can be unit tested
  // without a DOM; the panel wrappers below pass their current state in.
  function importRowStatusBucket(row) {
    if (row.status === 'added') return 'done';
    if (row.status === 'error') return 'error';
    return 'pending'; // pending + filling
  }

  function matchesImportFiltersFor(row, filter, statusFilter) {
    if (filter === 'standby' && row.kind !== 'standby') return false;
    if (filter === 'overtime' && row.kind !== 'overtime' && row.kind !== 'allowance') {
      return false;
    }
    if (statusFilter && importRowStatusBucket(row) !== statusFilter) return false;
    return true;
  }

  function countImportStatuses(rows) {
    const counts = { pending: 0, done: 0, error: 0 };
    (rows || []).forEach((r) => {
      counts[importRowStatusBucket(r)] += 1;
    });
    return counts;
  }

  function sumHoursByKind(rows) {
    const totals = { standby: 0, overtime: 0, allowance: 0 };
    (rows || []).forEach((r) => {
      if (totals[r.kind] === undefined) return;
      totals[r.kind] += Number(r.hours || 0);
    });
    return totals;
  }

  function matchPlanOption(options, planName) {
    const target = normalizeText(planName);
    return (
      options.find((o) => normalizeText(o.text) === target) ||
      options.find((o) => normalizeText(o.text).includes(target)) ||
      options.find((o) => target.includes('standby') && normalizeText(o.text).includes('standby')) ||
      options.find((o) => target.includes('overtime') && normalizeText(o.text).includes('overtime'))
    );
  }

  function matchContributionOption(options, row) {
    const nonEmpty = options.filter((o) => o.value !== '' && normalizeText(o.text) !== '');

    if (row.kind === 'standby') {
      if (row.rateType === 'SUNDAY_HOLIDAY' || normalizeText(row.optionLabel).includes('sunday')) {
        return nonEmpty.find((o) => {
          const t = normalizeText(o.text);
          return t.includes('sunday') || t.includes('holiday');
        });
      }
      return nonEmpty.find((o) => {
        const t = normalizeText(o.text);
        return t.includes('monday') && t.includes('saturday');
      });
    }

    if (row.isAllowanceEntry && row.allowancePercentage != null) {
      const pctNum = Number(row.allowancePercentage);
      const pctToken = `${pctNum}%`;
      const exactAll = nonEmpty.find((o) => {
        const t = normalizeText(o.text);
        return t.includes(pctToken) && (t.includes('overtime all') || t.includes('extra hours'));
      });
      if (exactAll) return exactAll;
      return nonEmpty.find((o) => normalizeText(o.text).includes(pctToken));
    }

    const target = normalizeText(row.optionLabel || 'Overtime hours');
    return (
      nonEmpty.find((o) => normalizeText(o.text) === target) ||
      nonEmpty.find((o) => normalizeText(o.text) === 'overtime hours')
    );
  }

  function setSelectValue(selectEl, value) {
    selectEl.focus();
    selectEl.value = value;
    selectEl.dispatchEvent(new Event('input', { bubbles: true }));
    selectEl.dispatchEvent(new Event('change', { bubbles: true }));
    selectEl.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  function setInputValue(inputEl, value) {
    inputEl.focus();
    const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
    if (proto && proto.set) {
      proto.set.call(inputEl, value);
    } else {
      inputEl.value = value;
    }
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    inputEl.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  function findManageContributionsButton() {
    const byId = document.querySelector('[id$=":AT3:_ATp:commandToolbarButton1"]');
    if (byId && isVisible(byId)) {
      return byId.querySelector('a, button') || byId;
    }
    const candidates = Array.from(document.querySelectorAll('button, a, [role="button"]'));
    return candidates.find(
      (el) => isVisible(el) && normalizeText(el.textContent) === 'manage contributions'
    );
  }

  function findDialogOkButton() {
    const byId = document.querySelector('[id$=":AT3:_ATp:d2::ok"]');
    if (byId && isVisible(byId)) return byId;
    const dialog = document.querySelector('[id$=":AT3:_ATp:d2"]');
    if (!dialog) return null;
    return Array.from(dialog.querySelectorAll('button')).find(
      (b) => isVisible(b) && normalizeText(b.textContent) === 'ok'
    );
  }

  async function selectAdfChoice(suffix, matcher, fieldLabel, log) {
    const contentEl = await waitForElement(
      () => {
        const el = document.querySelector(`[id$="${suffix}::content"]`);
        if (!el || !isVisible(el)) return null;
        if (el.disabled || el.getAttribute('aria-disabled') === 'true') return null;
        return el;
      },
      { label: `${fieldLabel} control (${suffix})` }
    );

    if (contentEl.tagName === 'SELECT') {
      const options = Array.from(contentEl.options).map((o) => ({
        value: o.value,
        text: o.text,
        el: o,
      }));
      const matched = matcher(options);
      if (!matched) {
        const avail = options.map((o) => `${o.value}="${o.text}"`).join(', ');
        throw new Error(`${fieldLabel} not found. Available: ${avail}`);
      }
      log(`Selecting ${fieldLabel}: ${matched.text} (value=${matched.value})`);
      setSelectValue(contentEl, matched.value);
      await waitForAdfSync();
      return;
    }

    const dropEl = document.querySelector(`[id$="${suffix}::drop"]`) || contentEl;
    clickElement(dropEl);

    const popEl = await waitForElement(
      () => {
        const pop = document.querySelector(`[id$="${suffix}::pop"]`);
        if (!pop || !isVisible(pop)) return null;
        const items = Array.from(pop.querySelectorAll('li[role="option"]')).filter(
          (li) => normalizeText(li.textContent) !== ''
        );
        return items.length > 0 ? pop : null;
      },
      { label: `${fieldLabel} dropdown list (${suffix}::pop)` }
    );

    const options = Array.from(popEl.querySelectorAll('li[role="option"]')).map((li) => ({
      value: li.getAttribute('_adfiv') ?? '',
      text: (li.textContent || '').trim(),
      el: li,
    }));

    const matched = matcher(options);
    if (!matched) {
      const avail = options.map((o) => `${o.value}="${o.text}"`).join(', ');
      throw new Error(`${fieldLabel} not found. Available: ${avail}`);
    }

    log(`Selecting ${fieldLabel}: ${matched.text} (value=${matched.value})`);
    matched.el.scrollIntoView({ block: 'nearest' });
    clickElement(matched.el);
    await waitForAdfSync();
  }

  async function fillSingleRowInMyHr(row, log) {
    stopChecksEnabled = true;
    throwIfAborted();
    const keysBefore = getNativeRowKeys();
    const existingPlan = document.querySelector('[id$=":AT3:_ATp:soc3::content"]');
    if (!existingPlan || !isVisible(existingPlan)) {
      log(`Opening "Manage Contributions" dialog for ${row.myhrDate} (${row.optionLabel}, ${row.hours}h)...`);
      const openBtn = findManageContributionsButton();
      if (!openBtn) {
        throw new Error('Could not find "Manage Contributions" button on this page');
      }
      clickElement(openBtn);
      await waitForElement(
        () => document.querySelector('[id$=":AT3:_ATp:soc3::content"]'),
        { label: 'Plan dropdown (soc3)' }
      );
      await waitForAdfSync();
    } else {
      log(`Using open dialog for ${row.myhrDate} (${row.optionLabel}, ${row.hours}h)...`);
    }

    throwIfAborted();
    await selectAdfChoice(
      ':AT3:_ATp:soc3',
      (options) => matchPlanOption(options, row.plan),
      `Plan "${row.plan}"`,
      log
    );

    throwIfAborted();
    await selectAdfChoice(
      ':AT3:_ATp:soc4',
      (options) => matchContributionOption(options, row),
      `Option "${row.optionLabel}"`,
      log
    );

    throwIfAborted();
    const dateInput = await waitForElement(
      () => document.querySelector('[id$=":screenEntryValueDate::content"]'),
      { label: 'Date input (screenEntryValueDate)' }
    );
    log(`Entering Date: ${row.myhrDate}`);
    setInputValue(dateInput, row.myhrDate);
    await waitForAdfSync();

    throwIfAborted();
    const hoursInput = await waitForElement(
      () => document.querySelector('[id$=":screenEntryValueNumber::content"]'),
      { label: 'Hours input (screenEntryValueNumber)' }
    );
    log(`Entering Hours: ${row.hours}`);
    setInputValue(hoursInput, row.hours);
    await waitForAdfSync();

    const okBtn = await waitForElement(findDialogOkButton, { label: 'Dialog OK button (d2::ok)' });
    // Last chance to abort: never click OK on a row the user asked to stop.
    throwIfAborted();
    log('Clicking OK...');
    clickElement(okBtn);
    // Past this point the row is committed, so keep stop checks off until the end.
    stopChecksEnabled = false;

    await waitForElementGone(
      () => document.querySelector('[id$=":AT3:_ATp:soc3::content"]'),
      { label: 'Manage Contributions dialog' }
    );
    await waitForAdfSync();

    // ADF can refresh table3::db slightly after the dialog closes, so poll for the new row key
    // instead of checking once.
    const pollStart = Date.now();
    let addedKey = null;
    while (Date.now() - pollStart < 5000) {
      addedKey = Array.from(getNativeRowKeys()).find((k) => !keysBefore.has(k)) || null;
      if (addedKey) break;
      await sleep(150);
    }

    stopChecksEnabled = true;
    log(`Added ${row.myhrDate} | ${row.optionLabel} | ${row.hours}h${addedKey ? ` (row #${addedKey})` : ''}`);
    return addedKey;
  }

  async function closeOpenAdfDialogs(log) {
    const wasEnabled = stopChecksEnabled;
    stopChecksEnabled = false;
    try {
      const cancelBtn =
        document.querySelector('[id$=":AT3:_ATp:d2::cancel"]') ||
        document.querySelector('[id$=":dialog1::cancel"]');
      if (cancelBtn && isVisible(cancelBtn)) {
        clickElement(cancelBtn);
        await sleep(400);
        log('Closed the half-filled MyHR dialog.');
      } else {
        const dateInput = document.querySelector('[id$=":screenEntryValueDate::content"]');
        if (dateInput && isVisible(dateInput)) {
          for (const type of ['keydown', 'keyup']) {
            dateInput.dispatchEvent(
              new KeyboardEvent(type, {
                key: 'Escape',
                code: 'Escape',
                keyCode: 27,
                which: 27,
                bubbles: true,
                cancelable: true,
              })
            );
          }
          await sleep(400);
          log('Dismissed the half-filled MyHR dialog.');
        }
      }
      await waitForAdfSync(8000);
    } catch (err) {
      log(`Cleanup note: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      stopChecksEnabled = wasEnabled;
    }
  }

  async function inspectNativeRowDetails(afrrk, log) {
    throwIfAborted();
    const updLink = document.querySelector(`[id$=":AT3:_ATp:table3:${afrrk}:cil1"]`);
    if (!updLink) throw new Error(`Update link for row #${afrrk} not found`);

    // Plain .click() only: clickElement's synthetic mousedown/mouseup pair can
    // double-activate ADF's client behavior and open/close the popup immediately.
    updLink.click();
    const dateEl = await waitForElement(
      () => document.querySelector('[id$=":screenEntryValueDate::content"]'),
      { label: `Date input for row #${afrrk}` }
    );
    await waitForAdfSync();

    const numEl = document.querySelector('[id$=":screenEntryValueNumber::content"]');
    const dutyDate = dateEl ? isoToMyhrDate(dateEl.value) : '';
    const hours = numEl && numEl.value !== '' ? formatHours(numEl.value) : '';

    // Closing the popup is cleanup, so never let Stop abort it halfway.
    stopChecksEnabled = false;

    const cancelBtn =
      document.querySelector('[id$=":AT3:_ATp:d2::cancel"]') ||
      document.querySelector('[id$=":dialog1::close"]') ||
      document.querySelector('[id$="::cancel"]');
    const dateInputFinder = () => document.querySelector('[id$=":screenEntryValueDate::content"]');

    if (cancelBtn) {
      clickElement(cancelBtn);
    } else if (dateInputFinder()) {
      // Some row detail popups (e.g. table3:<n>:dialog1) only expose OK, which would
      // re-apply the values. Escape dismisses them without touching the data.
      const escapeTarget = dateEl || document.body;
      escapeTarget.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          keyCode: 27,
          which: 27,
          bubbles: true,
          cancelable: true,
        })
      );
      escapeTarget.dispatchEvent(
        new KeyboardEvent('keyup', {
          key: 'Escape',
          code: 'Escape',
          keyCode: 27,
          which: 27,
          bubbles: true,
          cancelable: true,
        })
      );
    }

    if (dateInputFinder()) {
      try {
        await waitForElementGone(dateInputFinder, {
          label: `Row #${afrrk} detail popup`,
          timeoutMs: 6000,
        });
        await waitForAdfSync();
      } catch {
        log(`Note: row #${afrrk} detail popup stayed open; left it untouched.`);
      }
    }
    stopChecksEnabled = true;
    await sleep(150);
    log(`Read row #${afrrk}: date=${dutyDate || '?'}, hours=${hours || '?'}`);
    return { dutyDate, hours };
  }

  async function deleteNativeRow(afrrk, log, { confirmTimeoutMs = 5000, pollMs = 150 } = {}) {
    const delLink = document.querySelector(`[id$=":AT3:_ATp:table3:${afrrk}:cil4"]`);
    if (!delLink) throw new Error(`Delete link for row #${afrrk} not found`);
    log(`Deleting MyHR row #${afrrk}...`);
    // Plain .click() only: clickElement's synthetic mousedown/mouseup pair can
    // double-activate ADF's client behavior on cil4 and leave a ghost row behind.
    delLink.click();
    await waitForElement(
      () => document.querySelector('[id$=":AT3:d3::ok"]'),
      { label: 'Delete Compensation OK button' }
    );
    await waitForAdfSync();

    // The confirmation dialog can carry a "delete recurrences" style radio that
    // must be selected before OK actually submits the row for deletion.
    const delRb = document.querySelector('[id$=":AT3:deleteRB::content"]');
    if (delRb && !delRb.disabled && !delRb.checked) {
      delRb.click();
      await waitForAdfSync();
    }

    // ADF can re-render the dialog during sync, so re-query the button right before clicking it.
    const okBtn = document.querySelector('[id$=":AT3:d3::ok"]');
    if (!okBtn) throw new Error('Delete Compensation OK button disappeared after sync');
    okBtn.click();
    await waitForElementGone(
      () => document.querySelector('[id$=":AT3:d3::ok"]'),
      { label: 'Delete Compensation dialog' }
    );
    await waitForAdfSync();

    // The dialog closing is not proof of deletion: ADF tears the popup down
    // client-side before the server confirms. Wait for the row key to disappear.
    const pollStart = Date.now();
    while (Date.now() - pollStart < confirmTimeoutMs) {
      if (!getNativeRowKeys().has(String(afrrk))) {
        log(`Deleted MyHR row #${afrrk}.`);
        return;
      }
      await sleep(pollMs);
    }
    throw new Error(`MyHR row #${afrrk} was still present after delete`);
  }

  function findMountTarget() {
    const ahCt = document.querySelector('[id$=":AT3:_ATp::_ahCt"]');
    if (ahCt && ahCt.parentElement) {
      return { parent: ahCt.parentElement, before: ahCt };
    }
    const manageBtn = findManageContributionsButton();
    if (manageBtn) {
      const panel = manageBtn.closest('[id$=":AP1"]') || manageBtn.parentElement;
      if (panel && panel.parentElement) {
        return { parent: panel.parentElement, before: panel };
      }
    }
    return null;
  }

  function isTargetPage() {
    if (document.title.includes('Manage Personal Contributions')) return true;
    return Boolean(document.querySelector('[id$=":AT3:_ATp:commandToolbarButton1"]'));
  }

  // ---------------------------------------------------------------------------
  // Cross-browser WebExtension API (Chromium and Firefox 128+)
  //
  // Firefox exposes the promise-based `browser` namespace. Chromium exposes
  // `chrome`, which answers through a callback and, in MV3, also through a
  // promise when no callback is passed; older builds report the failure in
  // `runtime.lastError` instead of rejecting. These helpers hide that
  // difference. None of them throw: a persisted UI preference is a
  // convenience, so a blocked or missing storage API must never break the panel.
  // ---------------------------------------------------------------------------

  function getExtensionApi() {
    if (typeof globalThis === 'undefined') return null;
    return globalThis.browser ?? globalThis.chrome ?? null;
  }

  function runtimeLastError() {
    const api = getExtensionApi();
    try {
      return (api && api.runtime && api.runtime.lastError) || null;
    } catch {
      return null;
    }
  }

  function warnStorageFailure(action, err) {
    if (err && typeof console !== 'undefined' && console.warn) {
      console.warn(`[duty-tracker] ${action} failed`, err);
    }
  }

  // Resolves with `{ ok, value }` from whichever channel answers first. A
  // missing storage API resolves `{ ok: false }` instead of rejecting.
  function callStorageMethod(method, args, action) {
    return new Promise((resolve) => {
      let settled = false;
      const settle = (ok, value) => {
        if (settled) return;
        settled = true;
        resolve({ ok, value });
      };
      const onFailure = (err) => {
        warnStorageFailure(action, err);
        settle(false, undefined);
      };

      const api = getExtensionApi();
      const local = api && api.storage ? api.storage.local : null;
      if (!local || typeof local[method] !== 'function') {
        onFailure(new Error('extension storage is unavailable'));
        return;
      }

      // The outcome arrives in the callback on Chromium (the failure lands in
      // runtime.lastError) and in the returned promise on Firefox. Chromium
      // MV3 also returns a promise, so whichever channel answers first wins.
      const onResult = (value) => {
        const lastError = runtimeLastError();
        if (lastError) {
          onFailure(lastError);
          return;
        }
        settle(true, value);
      };
      // Firefox's `browser` namespace is promise-only, so it must not receive a
      // callback argument.
      const promiseOnly = api === globalThis.browser;

      try {
        const maybePromise = promiseOnly
          ? local[method](...args)
          : local[method](...args, onResult);
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then((value) => settle(true, value), onFailure);
          return;
        }
        if (promiseOnly) {
          // A callback-only implementation behind a `browser` alias.
          local[method](...args, onResult);
        }
      } catch (err) {
        onFailure(err);
      }
    });
  }

  // Reads one key from extension storage, resolving undefined when the value is
  // missing or storage is unavailable.
  function readStorageKey(key) {
    return callStorageMethod('get', [[key]], `reading storage key "${key}"`).then((outcome) => {
      const result = outcome.value;
      if (!outcome.ok || !result || typeof result !== 'object') return undefined;
      return result[key];
    });
  }

  // Writes several keys at once, resolving true only when the write landed.
  function writeStorageValues(values) {
    return callStorageMethod('set', [values], 'writing extension storage').then(
      (outcome) => outcome.ok
    );
  }

  function getExtensionVersion() {
    try {
      const api = getExtensionApi();
      const manifest =
        api && api.runtime && typeof api.runtime.getManifest === 'function'
          ? api.runtime.getManifest()
          : null;
      return (manifest && manifest.version) || '0.0.0';
    } catch {
      return '0.0.0';
    }
  }

  let panelHost = null;
  let panelCompact = false;
  const adjustedContainers = new Map();

  function nearestClipBottom(host) {
    let bottom = window.innerHeight;
    let el = host.parentElement;
    for (let depth = 0; el && el !== document.documentElement && depth < 30; depth += 1) {
      const style = window.getComputedStyle(el);
      const clips =
        style.overflow !== 'visible' ||
        style.overflowY !== 'visible' ||
        style.overflowX !== 'visible';
      if (clips) {
        const rect = el.getBoundingClientRect();
        if (rect.height > 0) bottom = Math.min(bottom, rect.bottom);
      }
      el = el.parentElement;
    }
    return bottom;
  }

  function restoreAdjustedContainers() {
    adjustedContainers.forEach((previous, el) => {
      el.style.height = previous.height;
      el.style.minHeight = previous.minHeight;
    });
    adjustedContainers.clear();
  }

  // ADF stacks fixed-height wrappers around the table region (all ~845px tall, some
  // `overflow: hidden`), leaving dead white space below them. While our panel is
  // expanded, grow those wrappers up to the window so the panel can use the height.
  function expandAdjustedContainers(host, neededBottom) {
    const chain = [];
    let el = host.parentElement;
    for (let depth = 0; el && el !== document.documentElement && depth < 30; depth += 1) {
      chain.push(el);
      el = el.parentElement;
    }

    for (let i = chain.length - 1; i >= 0; i -= 1) {
      const node = chain[i];
      const style = window.getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      if (rect.height <= 0 || rect.bottom >= neededBottom) continue;
      const sized = /px$/.test(style.height) || /px$/.test(style.minHeight);
      if (!sized) continue;
      const parentBottom = node.parentElement
        ? node.parentElement.getBoundingClientRect().bottom
        : window.innerHeight;
      const capacity = Math.max(0, Math.min(parentBottom, window.innerHeight) - rect.top);
      const target = Math.min(rect.height + (neededBottom - rect.bottom), capacity);
      if (target <= rect.height + 1) continue;
      if (!adjustedContainers.has(node)) {
        adjustedContainers.set(node, { height: node.style.height, minHeight: node.style.minHeight });
      }
      node.style.height = `${Math.round(target)}px`;
    }
  }

  let panelHeightRaf = 0;

  function applyPanelHeight() {
    if (!panelHost || !panelHost.isConnected) return;
    if (panelCompact) {
      restoreAdjustedContainers();
      panelHost.style.setProperty('--dt-max-h', '520px');
      return;
    }

    const top = panelHost.getBoundingClientRect().top;
    expandAdjustedContainers(panelHost, window.innerHeight - 8);
    const clipBottom = nearestClipBottom(panelHost);
    const available = Math.max(
      380,
      Math.min(
        820,
        Math.round(clipBottom - top - 8),
        Math.floor(window.innerHeight - top - 24)
      )
    );
    panelHost.style.setProperty('--dt-max-h', `${available}px`);
  }

  function schedulePanelHeight() {
    if (panelHeightRaf) return;
    panelHeightRaf = requestAnimationFrame(() => {
      panelHeightRaf = 0;
      applyPanelHeight();
    });
  }

  function mountPanel() {
    if (document.getElementById(HOST_ID)) return;
    if (!isTargetPage()) return;

    const target = findMountTarget();
    if (!target) return;

    const host = document.createElement('div');
    host.id = HOST_ID;
    host.style.margin = '10px 0 16px 0';
    target.parent.insertBefore(host, target.before);

    const shadow = host.attachShadow({ mode: 'open' });
    const extensionVersion = getExtensionVersion();
    panelHost = host;

    const state = {
      filter: 'all', // type filter: 'all' | 'standby' | 'overtime'
      statusFilter: null, // status filter: null | 'pending' | 'done' | 'error'
      rows: [],
      rowCache: loadRowCache(),
      nativeRows: [],
      showProcessed: false,
      running: false,
      stopRequested: false,
      collapsed: false,
      hideNativeTable: true,
      showPaste: false,
      showLogs: false,
      error: null,
      logs: [],
    };

    function addLog(msg) {
      const ts = new Date().toLocaleTimeString('en-GB', { hour12: false });
      state.logs.push(`[${ts}] ${msg}`);
      if (state.logs.length > 250) state.logs.shift();
      renderLogs();
    }

    shadow.innerHTML = `
      <style>
        :host { all: initial; display: block; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; }
        * { box-sizing: border-box; }
        .shell {
          background: #f8fafc;
          border: 1px solid #cbd5e1;
          border-radius: 10px;
          box-shadow: 0 2px 10px rgba(15, 23, 42, 0.07);
          overflow: hidden;
          display: flex;
          flex-direction: column;
          height: var(--dt-max-h, 520px);
          min-height: 340px;
          max-height: var(--dt-max-h, calc(100vh - 220px));
        }
        .shell.is-collapsed {
          height: auto;
          min-height: 0;
          max-height: none;
        }
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 8px 14px;
          background: #0f172a;
          color: #f8fafc;
          flex: 0 0 auto;
        }
        .title {
          font-size: 14px;
          font-weight: 600;
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .badge-version {
          font-size: 11px;
          font-weight: 500;
          background: #334155;
          color: #e2e8f0;
          padding: 2px 7px;
          border-radius: 999px;
        }
        .header-actions {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .body {
          padding: 10px 12px;
          display: flex;
          flex-direction: column;
          gap: 10px;
          flex: 1 1 0;
          min-height: 0;
          overflow: hidden;
        }
        .body.collapsed { display: none; }
        .split-grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: 10px;
          align-items: stretch;
          flex: 1 1 0;
          min-height: 0;
          overflow-y: auto;
        }
        @media (min-width: 1200px) {
          .split-grid {
            grid-template-columns: 1fr 1fr;
            grid-template-rows: auto auto minmax(0, 1fr);
            align-items: stretch;
            overflow: hidden;
          }
        }
        @media (max-width: 1199px) {
          .split-grid .table-wrap { max-height: 45vh; }
        }
        .pane {
          background: #ffffff;
          border: 1px solid #d1d5db;
          border-radius: 8px;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          height: 100%;
          min-width: 0;
          min-height: 0;
        }
        @media (min-width: 1200px) {
          .pane {
            display: grid;
            grid-template-rows: subgrid;
            grid-row: 1 / -1;
          }
        }
        .pane-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 8px 12px;
          border-bottom: 1px solid #e2e8f0;
          font-size: 13px;
          font-weight: 700;
          flex: 0 0 auto;
          flex-wrap: wrap;
        }
        .pane-header.dt-pane {
          background: #eff6ff;
          color: #1e3a8a;
          border-top: 3px solid #2563eb;
        }
        .pane-header.myhr-pane {
          background: #ecfdf5;
          color: #065f46;
          border-top: 3px solid #059669;
        }
        .pane-summary {
          padding: 8px 12px 0;
          min-height: 30px;
          min-width: 0;
        }
        .pane-table {
          padding: 8px 12px 10px;
          min-height: 0;
          min-width: 0;
          display: flex;
          flex-direction: column;
        }
        .action-bar {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          align-items: center;
          flex: 0 0 auto;
        }
        .action-divider {
          width: 1px;
          min-height: 16px;
          align-self: stretch;
          background: #cbd5e1;
          margin: 0 2px;
        }
        .toolbar-group {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 6px;
        }
        input[type="text"], textarea {
          font-family: inherit;
          font-size: 12.5px;
          padding: 5px 9px;
          border: 1px solid #cbd5e1;
          border-radius: 6px;
          background: #fff;
          color: #0f172a;
        }
        input[type="text"]:focus, textarea:focus {
          outline: 2px solid #2563eb;
          outline-offset: -1px;
        }
        textarea {
          width: 100%;
          min-height: 68px;
          max-height: 140px;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 11.5px;
        }
        button {
          font-family: inherit;
          font-size: 12px;
          font-weight: 500;
          padding: 5px 10px;
          border-radius: 6px;
          border: 1px solid #cbd5e1;
          background: #f8fafc;
          color: #0f172a;
          cursor: pointer;
          transition: background 0.12s;
        }
        button:hover:not(:disabled) { background: #e2e8f0; }
        button:disabled { opacity: 0.5; cursor: not-allowed; }
        button.primary {
          background: #2563eb;
          border-color: #2563eb;
          color: #ffffff;
        }
        button.primary:hover:not(:disabled) { background: #1d4ed8; }
        button.emerald {
          background: #059669;
          border-color: #059669;
          color: #ffffff;
        }
        button.emerald:hover:not(:disabled) { background: #047857; }
        button.danger {
          background: #dc2626;
          border-color: #dc2626;
          color: #ffffff;
        }
        button.danger:hover:not(:disabled) { background: #b91c1c; }
        button.sm {
          padding: 3px 7px;
          font-size: 11px;
        }
        button.sm-danger {
          padding: 3px 7px;
          font-size: 11px;
          color: #b91c1c;
          border-color: #fecaca;
          background: #fef2f2;
        }
        button.sm-danger:hover:not(:disabled) { background: #fee2e2; }
        button.ghost-dark {
          background: transparent;
          border-color: #475569;
          color: #e2e8f0;
          padding: 4px 10px;
          font-size: 12px;
        }
        button.ghost-dark:hover:not(:disabled) { background: #1e293b; }
        .filter-pill {
          padding: 3px 9px;
          border-radius: 999px;
          font-size: 11.5px;
          border: 1px solid #cbd5e1;
          background: #fff;
          color: #475569;
        }
        .filter-pill.active {
          background: #0f172a;
          border-color: #0f172a;
          color: #fff;
        }
        .filter-divider {
          width: 1px;
          min-height: 16px;
          align-self: stretch;
          background: #cbd5e1;
          margin: 0 2px;
        }
        .error-banner {
          background: #fef2f2;
          border: 1px solid #fecaca;
          color: #991b1b;
          padding: 8px 12px;
          border-radius: 6px;
          font-size: 12.5px;
          flex: 0 0 auto;
        }
        .summary {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          font-size: 11.5px;
          flex: 0 0 auto;
        }
        .chip {
          background: #f1f5f9;
          border: 1px solid #e2e8f0;
          border-radius: 999px;
          padding: 3px 9px;
          color: #334155;
        }
        .chip strong { color: #0f172a; }
        .chip.warn { background: #fffbeb; border-color: #fde68a; color: #92400e; }
        .table-wrap {
          border: 1px solid #e2e8f0;
          border-radius: 6px;
          overflow: auto;
          scrollbar-gutter: stable;
          flex: 1 1 0;
          min-height: 60px;
          max-height: none;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          font-size: 12px;
        }
        th {
          text-align: left;
          background: #f8fafc;
          color: #475569;
          font-weight: 600;
          font-size: 12px;
          padding: 4px 8px;
          border-bottom: 1px solid #e2e8f0;
          position: sticky;
          top: 0;
          z-index: 1;
          white-space: nowrap;
        }
        thead th {
          height: 32px;
          box-sizing: border-box;
        }
        td {
          padding: 4px 8px;
          font-size: 12px;
          border-bottom: 1px solid #f1f5f9;
          vertical-align: middle;
        }
        tbody td {
          height: 34px;
          padding: 0 8px;
          white-space: nowrap;
          box-sizing: border-box;
          vertical-align: middle;
        }
        tbody td.empty {
          height: auto;
          padding: 12px;
          white-space: normal;
        }
        tr:last-child td { border-bottom: none; }
        tr.row-added { background: #f0fdf4; }
        tr.row-filling { background: #eff6ff; }
        tr.row-error { background: #fef2f2; }
        .num { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
        .muted { color: #94a3b8; font-style: italic; }
        .pill {
          display: inline-block;
          padding: 2px 7px;
          border-radius: 999px;
          font-size: 10.5px;
          font-weight: 600;
          white-space: nowrap;
        }
        .pill-standby { background: #e0f2fe; color: #0369a1; }
        .pill-overtime { background: #fef3c7; color: #92400e; }
        .pill-allowance { background: #ede9fe; color: #6d28d9; }
        .pill-other { background: #f1f5f9; color: #475569; }
        .status-pending { color: #64748b; }
        .status-filling { color: #2563eb; font-weight: 600; }
        .status-added { color: #15803d; font-weight: 600; }
        .status-error { color: #b91c1c; font-weight: 600; }
        .actions-cell { display: flex; gap: 4px; justify-content: flex-end; white-space: nowrap; }
        .empty {
          padding: 12px;
          text-align: center;
          color: #64748b;
          font-size: 12px;
        }
        .logs {
          background: #0f172a;
          color: #cbd5e1;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 11px;
          padding: 8px 10px;
          border-radius: 6px;
          max-height: 120px;
          overflow: auto;
          white-space: pre-wrap;
          flex: 0 0 auto;
        }
      </style>
      <div class="shell">
        <div class="header">
          <div class="title">
            <span>Duty Tracker &rarr; MyHR Helper</span>
            <span class="badge-version">v${extensionVersion}</span>
          </div>
          <div class="header-actions">
            <button class="ghost-dark" id="btn-toggle-logs">Show log</button>
            <button class="ghost-dark" id="btn-toggle-native">Show original MyHR view</button>
            <button class="ghost-dark" id="btn-collapse">Collapse</button>
          </div>
        </div>

        <div class="body" id="panel-body">
          <div class="action-bar">
            <div class="toolbar-group">
              <button class="primary" id="btn-paste-clipboard" title="Paste the report JSON copied by Duty Tracker's Copy for MyHR">Paste Clipboard</button>
              <button id="btn-toggle-paste">Paste JSON</button>
            </div>
            <span class="action-divider" aria-hidden="true"></span>
            <div class="toolbar-group">
              <button id="btn-test-one" disabled>Test 1 row</button>
              <button class="primary" id="btn-fill-all" disabled>Fill selected &rarr; MyHR</button>
              <button class="danger" id="btn-stop-import" style="display:none;">Stop</button>
              <button id="btn-reset" disabled>Reset</button>
            </div>
          </div>

          <div id="paste-box" style="display:none; flex-direction:column; gap:6px; flex:0 0 auto;">
            <textarea id="paste-input" placeholder='Paste the JSON copied by Duty Tracker&apos;s &quot;Copy for MyHR&quot; (or an array of rows)'></textarea>
            <div class="toolbar-group">
              <button class="primary" id="btn-parse-json">Load Pasted JSON</button>
            </div>
          </div>

          <div id="error-banner" class="error-banner" style="display:none;"></div>

          <div class="split-grid">
            <!-- LEFT PANE: DUTY TRACKER SOURCE -->
            <section class="pane">
              <div class="pane-header dt-pane">
                <span>1. Duty Tracker (Source to Import)</span>
                <div class="toolbar-group">
                  <button class="filter-pill active" data-filter="all">All</button>
                  <button class="filter-pill" data-filter="standby">Standby</button>
                  <button class="filter-pill" data-filter="overtime">Overtime</button>
                  <span class="filter-divider" aria-hidden="true"></span>
                  <button class="filter-pill" data-status="pending">Pending</button>
                  <button class="filter-pill" data-status="done">Added</button>
                  <button class="filter-pill" data-status="error">Error</button>
                </div>
              </div>
              <div class="pane-summary">
                <div id="import-summary" class="summary"></div>
              </div>
              <div class="pane-table">
                <div class="table-wrap" id="import-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th style="width:28px;"><input type="checkbox" id="check-all" checked /></th>
                        <th style="width:94px;">Duty Date</th>
                        <th style="width:46px;">Day</th>
                        <th>Plan</th>
                        <th>Option</th>
                        <th style="width:58px; text-align:right;">Hours</th>
                        <th style="width:72px;">Status</th>
                        <th style="width:62px; text-align:right;">Action</th>
                      </tr>
                    </thead>
                    <tbody id="import-tbody"></tbody>
                  </table>
                </div>
              </div>
            </section>

            <!-- RIGHT PANE: LIVE IN MYHR -->
            <section class="pane">
              <div class="pane-header myhr-pane">
                <span>2. Currently in MyHR (<span id="myhr-new-count">0</span> New)</span>
                <div class="toolbar-group">
                  <button class="emerald" id="btn-sync-details">Read hidden dates &amp; hours</button>
                  <button id="btn-toggle-processed">Show Processed (0)</button>
                  <button class="danger" id="btn-stop-myhr" style="display:none;">Stop</button>
                </div>
              </div>
              <div class="pane-summary">
                <div id="myhr-summary" class="summary"></div>
              </div>
              <div class="pane-table">
                <div class="table-wrap" id="myhr-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th style="width:94px;">Duty Date</th>
                        <th style="width:46px;">Day</th>
                        <th>Plan</th>
                        <th>Option</th>
                        <th style="width:58px; text-align:right;">Hours</th>
                        <th style="width:68px;">Status</th>
                        <th style="width:105px; text-align:right;">Actions</th>
                      </tr>
                    </thead>
                    <tbody id="myhr-tbody"></tbody>
                  </table>
                </div>
              </div>
            </section>
          </div>

          <div id="logs" class="logs" style="display:none;"></div>
        </div>
      </div>
    `;

    const els = {
      shell: shadow.querySelector('.shell'),
      body: shadow.getElementById('panel-body'),
      myhrNewCount: shadow.getElementById('myhr-new-count'),
      btnCollapse: shadow.getElementById('btn-collapse'),
      btnToggleNative: shadow.getElementById('btn-toggle-native'),
      errorBanner: shadow.getElementById('error-banner'),
      myhrSummary: shadow.getElementById('myhr-summary'),
      myhrTbody: shadow.getElementById('myhr-tbody'),
      myhrTableWrap: shadow.getElementById('myhr-table-wrap'),
      btnSyncDetails: shadow.getElementById('btn-sync-details'),
      btnToggleProcessed: shadow.getElementById('btn-toggle-processed'),
      btnStopMyhr: shadow.getElementById('btn-stop-myhr'),
      btnPasteClipboard: shadow.getElementById('btn-paste-clipboard'),
      btnTogglePaste: shadow.getElementById('btn-toggle-paste'),
      pasteBox: shadow.getElementById('paste-box'),
      pasteInput: shadow.getElementById('paste-input'),
      btnParseJson: shadow.getElementById('btn-parse-json'),
      importSummary: shadow.getElementById('import-summary'),
      importTableWrap: shadow.getElementById('import-table-wrap'),
      checkAll: shadow.getElementById('check-all'),
      importTbody: shadow.getElementById('import-tbody'),
      btnTestOne: shadow.getElementById('btn-test-one'),
      btnFillAll: shadow.getElementById('btn-fill-all'),
      btnStopImport: shadow.getElementById('btn-stop-import'),
      btnReset: shadow.getElementById('btn-reset'),
      btnToggleLogs: shadow.getElementById('btn-toggle-logs'),
      logs: shadow.getElementById('logs'),
      filterPills: Array.from(shadow.querySelectorAll('.filter-pill[data-filter]')),
      statusPills: Array.from(shadow.querySelectorAll('.filter-pill[data-status]')),
    };

    // Both tables share one Y grid, so they share one scroll offset: moving either pane mirrors
    // scrollTop to the other. The guard lives until the next frame, so the mirrored event that
    // follows the write cannot bounce back.
    let syncingScroll = false;

    function mirrorScroll(source, target) {
      if (syncingScroll || target.scrollTop === source.scrollTop) return;
      syncingScroll = true;
      target.scrollTop = source.scrollTop;
      requestAnimationFrame(() => {
        syncingScroll = false;
      });
    }

    els.importTableWrap.addEventListener('scroll', () =>
      mirrorScroll(els.importTableWrap, els.myhrTableWrap)
    );
    els.myhrTableWrap.addEventListener('scroll', () =>
      mirrorScroll(els.myhrTableWrap, els.importTableWrap)
    );

    function renderLogs() {
      els.logs.textContent = state.logs.join('\n');
      els.logs.scrollTop = els.logs.scrollHeight;
    }

    function setError(msg) {
      state.error = msg;
      if (msg) {
        els.errorBanner.textContent = msg;
        els.errorBanner.style.display = 'block';
      } else {
        els.errorBanner.style.display = 'none';
      }
    }

    function syncNativeVisibility() {
      const nativeContainer = document.querySelector('[id$=":AT3:_ATp::_ahCt"]');
      if (nativeContainer) {
        nativeContainer.classList.toggle('dt-myhr-hidden-native', state.hideNativeTable);
      }
    }

    function refreshNativeRows() {
      state.nativeRows = readNativeMyhrRows(state.rowCache);
    }

    function renderMyhrTab() {
      refreshNativeRows();
      const newRows = state.nativeRows.filter((r) => r.status === 'New');
      const processedRows = state.nativeRows.filter((r) => r.status !== 'New');
      const missingCount = newRows.filter((r) => r.needsInspect).length;

      els.myhrNewCount.textContent = String(newRows.length);
      els.btnToggleProcessed.textContent = state.showProcessed
        ? `Hide Processed (${processedRows.length})`
        : `Show Processed (${processedRows.length})`;
      els.btnSyncDetails.disabled = state.running || missingCount === 0;
      els.btnSyncDetails.textContent =
        missingCount > 0
          ? `Read hidden dates & hours (${missingCount})`
          : 'All details synced';
      els.btnStopMyhr.style.display = state.running ? 'inline-block' : 'none';

      const {
        standby: standbyHours,
        overtime: overtimeHours,
        allowance: allowanceHours,
      } = sumHoursByKind(newRows);

      els.myhrSummary.innerHTML = `
        <span class="chip">New rows: <strong>${newRows.length}</strong></span>
        <span class="chip">Standby: <strong>${standbyHours.toFixed(2)}h</strong></span>
        <span class="chip">Overtime: <strong>${overtimeHours.toFixed(2)}h</strong></span>
        <span class="chip">Allowance: <strong>${allowanceHours.toFixed(2)}h</strong></span>
        ${missingCount > 0 ? `<span class="chip warn">${missingCount} row(s) missing hidden date/hours</span>` : ''}
      `;

      const displayRows = state.showProcessed ? [...newRows, ...processedRows] : newRows;

      if (displayRows.length === 0) {
        els.myhrTbody.innerHTML =
          '<tr><td colspan="7" class="empty">No pending (New) contributions yet. Switch to <strong>Import from Duty Tracker</strong> to fill your hours.</td></tr>';
        return;
      }

      els.myhrTbody.innerHTML = '';
      displayRows.forEach((row) => {
        const tr = document.createElement('tr');
        const pillClass =
          row.kind === 'standby'
            ? 'pill-standby'
            : row.kind === 'allowance'
              ? 'pill-allowance'
              : row.kind === 'overtime'
                ? 'pill-overtime'
                : 'pill-other';

        const dateHtml = row.dutyDate
          ? `<strong>${row.dutyDate}</strong>`
          : `<span class="muted" title="Hidden by MyHR; click Read hidden dates & hours">Hidden</span>`;

        const hoursHtml = row.hours
          ? row.hours
          : `<span class="muted" title="Hidden by MyHR; click Read hidden dates & hours">?</span>`;

        tr.innerHTML = `
          <td>${dateHtml}</td>
          <td>${row.dayLabel || '<span class="muted">-</span>'}</td>
          <td><span class="pill ${pillClass}">${row.plan}</span></td>
          <td>${row.option}</td>
          <td class="num">${hoursHtml}</td>
          <td><span class="${row.status === 'New' ? 'status-added' : 'status-pending'}">${row.status}</span></td>
          <td>
            <div class="actions-cell">
              ${row.hasEdit ? `<button class="sm" data-act="edit" ${state.running ? 'disabled' : ''}>Edit</button>` : ''}
              ${row.hasDelete ? `<button class="sm-danger" data-act="delete" ${state.running ? 'disabled' : ''}>Delete</button>` : ''}
            </div>
          </td>
        `;

        const editBtn = tr.querySelector('[data-act="edit"]');
        if (editBtn) {
          editBtn.addEventListener('click', () => {
            const link = document.querySelector(`[id$=":AT3:_ATp:table3:${row.afrrk}:cil1"]`);
            // Plain .click() avoids ADF double-activation on the cil1 anchor.
            if (link) link.click();
          });
        }

        const delBtn = tr.querySelector('[data-act="delete"]');
        if (delBtn) {
          delBtn.addEventListener('click', async () => {
            if (state.running) return;
            setError(null);
            state.running = true;
            render();
            try {
              await deleteNativeRow(row.afrrk, addLog);
              delete state.rowCache[row.afrrk];
              saveRowCache(state.rowCache);
            } catch (err) {
              setError(`Delete failed: ${err.message}`);
            } finally {
              state.running = false;
              render();
            }
          });
        }

        els.myhrTbody.appendChild(tr);
      });
    }

    function matchesImportFilters(row) {
      return matchesImportFiltersFor(row, state.filter, state.statusFilter);
    }

    function renderImportTab() {
      const counts = countImportStatuses(state.rows);

      els.statusPills.forEach((btn) => {
        const key = btn.dataset.status;
        const count = counts[key] || 0;
        const label = key === 'done' ? 'Added' : key === 'error' ? 'Error' : 'Pending';
        btn.textContent = count > 0 ? `${label} (${count})` : label;
        btn.classList.toggle('active', state.statusFilter === key);
      });

      const visibleRows = state.rows.filter(matchesImportFilters);

      els.filterPills.forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.filter === state.filter);
      });

      const selectedPending = visibleRows.filter((r) => r.selected && r.status !== 'added');
      els.btnTestOne.disabled = state.running || selectedPending.length === 0;
      els.btnFillAll.disabled = state.running || selectedPending.length === 0;
      els.btnReset.disabled = state.running || state.rows.length === 0;

      if (state.rows.length === 0) {
        // Row 2 keeps its height even with no rows, so both tables start on the same Y pixel.
        els.importSummary.innerHTML = '';
        els.importTbody.innerHTML =
          '<tr><td colspan="8" class="empty">Click "Copy for MyHR" in Duty Tracker, then click Paste Clipboard (or Paste JSON) to load your hours.</td></tr>';
        return;
      }

      const {
        standby: standbyHours,
        overtime: overtimeHours,
        allowance: allowanceHours,
      } = sumHoursByKind(state.rows.filter((r) => r.selected));
      const addedCount = state.rows.filter((r) => r.status === 'added').length;

      els.importSummary.innerHTML = `
        <span class="chip">Selected: <strong>${state.rows.filter((r) => r.selected).length}/${state.rows.length}</strong></span>
        <span class="chip">Standby: <strong>${standbyHours.toFixed(2)}h</strong></span>
        <span class="chip">Overtime: <strong>${overtimeHours.toFixed(2)}h</strong></span>
        <span class="chip">Allowance: <strong>${allowanceHours.toFixed(2)}h</strong></span>
        <span class="chip">Added: <strong>${addedCount}</strong></span>
      `;

      els.checkAll.checked = visibleRows.length > 0 && visibleRows.every((r) => r.selected);

      if (visibleRows.length === 0) {
        els.importTbody.innerHTML =
          '<tr><td colspan="8" class="empty">No rows match this filter.</td></tr>';
        return;
      }

      els.importTbody.innerHTML = '';
      visibleRows.forEach((row) => {
        const tr = document.createElement('tr');
        if (row.status === 'added') tr.className = 'row-added';
        else if (row.status === 'filling') tr.className = 'row-filling';
        else if (row.status === 'error') tr.className = 'row-error';

        const pillClass =
          row.kind === 'standby'
            ? 'pill-standby'
            : row.kind === 'allowance'
              ? 'pill-allowance'
              : 'pill-overtime';

        const statusLabel =
          row.status === 'added'
            ? 'Added'
            : row.status === 'filling'
              ? 'Filling...'
              : row.status === 'error'
                ? 'Error'
                : 'Pending';

        tr.innerHTML = `
          <td><input type="checkbox" ${row.selected ? 'checked' : ''} ${state.running ? 'disabled' : ''} /></td>
          <td><strong>${row.myhrDate}</strong></td>
          <td>${row.dayLabel}</td>
          <td><span class="pill ${pillClass}">${row.plan}</span></td>
          <td>${row.optionLabel}${row.capped ? ' <small style="color:#64748b;">(capped)</small>' : ''}</td>
          <td class="num">${row.hours}</td>
          <td class="status-${row.status}" title="${row.error ? row.error.replace(/"/g, '&quot;') : ''}">${statusLabel}</td>
          <td>
            <div class="actions-cell">
              <button class="sm" data-act="add-one" ${state.running ? 'disabled' : ''}>${row.status === 'added' ? 'Re-add' : 'Add'}</button>
            </div>
          </td>
        `;

        tr.querySelector('input[type="checkbox"]').addEventListener('change', (e) => {
          row.selected = e.target.checked;
          render();
        });

        tr.querySelector('[data-act="add-one"]').addEventListener('click', () => {
          runFillRows([row]);
        });

        els.importTbody.appendChild(tr);
      });
    }

    function syncStopButtons() {
      [els.btnStopImport, els.btnStopMyhr].forEach((btn) => {
        if (!btn) return;
        btn.style.display = state.running ? 'inline-block' : 'none';
        btn.disabled = false;
        btn.textContent = state.running && abortRequested ? 'Stopping...' : 'Stop';
      });
    }

    function render() {
      // Showing MyHR's own table means our panel body must get out of the way: ADF's
      // fixed-height container clips everything below the header otherwise.
      const nativeView = !state.hideNativeTable;
      panelCompact = state.collapsed || nativeView;
      els.body.classList.toggle('collapsed', panelCompact);
      els.shell.classList.toggle('is-collapsed', panelCompact);
      els.btnCollapse.textContent = state.collapsed ? 'Expand' : 'Collapse';
      els.btnCollapse.style.display = nativeView ? 'none' : '';
      els.btnToggleNative.textContent = nativeView
        ? 'Back to Duty Tracker view'
        : 'Show original MyHR view';
      host.style.margin = nativeView ? '0 0 6px 0' : '10px 0 16px 0';
      els.pasteBox.style.display = state.showPaste ? 'flex' : 'none';
      els.logs.style.display = state.showLogs ? 'block' : 'none';
      els.btnToggleLogs.textContent = state.showLogs ? 'Hide log' : 'Show log';

      syncNativeVisibility();
      renderMyhrTab();
      renderImportTab();
      syncStopButtons();
      schedulePanelHeight();
    }

    async function runFillRows(toProcess) {
      setError(null);
      if (!toProcess || toProcess.length === 0) return;

      state.running = true;
      state.stopRequested = false;
      abortRequested = false;
      stopChecksEnabled = true;
      state.showLogs = true;
      render();

      try {
        for (const row of toProcess) {
          if (abortRequested) break;
          row.status = 'filling';
          row.error = null;
          render();
          try {
            const addedKey = await fillSingleRowInMyHr(row, addLog);
            row.status = 'added';
            if (addedKey) {
              state.rowCache[addedKey] = {
                dutyDate: row.myhrDate,
                hours: row.hours,
              };
              saveRowCache(state.rowCache);
            }
          } catch (err) {
            if (isStopAbort(err)) {
              row.status = 'pending';
              row.error = null;
              await closeOpenAdfDialogs(addLog);
              addLog('Stopped by user.');
              break;
            }
            row.status = 'error';
            row.error = err instanceof Error ? err.message : String(err);
            addLog(`ERROR on ${row.myhrDate} (${row.optionLabel}): ${row.error}`);
            setError(`Stopped on ${row.myhrDate} (${row.optionLabel}): ${row.error}`);
            render();
            break;
          }
          render();
        }
      } finally {
        abortRequested = false;
        state.stopRequested = false;
        stopChecksEnabled = true;
        state.running = false;
        render();
      }
    }

    async function syncMissingNativeDetails() {
      setError(null);
      refreshNativeRows();
      const missing = state.nativeRows.filter((r) => r.needsInspect);
      if (missing.length === 0) return;

      state.running = true;
      state.stopRequested = false;
      abortRequested = false;
      stopChecksEnabled = true;
      state.showLogs = true;
      render();

      try {
        for (const row of missing) {
          if (abortRequested) break;
          try {
            const details = await inspectNativeRowDetails(row.afrrk, addLog);
            state.rowCache[row.afrrk] = {
              dutyDate: details.dutyDate || row.dutyDate,
              hours: details.hours || row.hours,
            };
            saveRowCache(state.rowCache);
            render();
          } catch (err) {
            if (isStopAbort(err)) {
              await closeOpenAdfDialogs(addLog);
              addLog('Stopped by user.');
              break;
            }
            const msg = err instanceof Error ? err.message : String(err);
            addLog(`ERROR inspecting row #${row.afrrk}: ${msg}`);
            setError(`Stopped inspecting row #${row.afrrk}: ${msg}`);
            break;
          }
        }
      } finally {
        abortRequested = false;
        state.stopRequested = false;
        stopChecksEnabled = true;
        state.running = false;
        render();
      }
    }

    els.btnCollapse.addEventListener('click', () => {
      state.collapsed = !state.collapsed;
      render();
    });

    els.btnToggleNative.addEventListener('click', () => {
      state.hideNativeTable = !state.hideNativeTable;
      // Fire and forget: the toggle must flip even when storage is blocked.
      void writeStorageValues({ [STORAGE_KEY_HIDE_NATIVE]: state.hideNativeTable });
      render();
    });

    els.btnPasteClipboard.addEventListener('click', async () => {
      setError(null);
      try {
        if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
          throw new Error('this browser exposes no clipboard API');
        }
        const text = await navigator.clipboard.readText();
        const parsed = JSON.parse(text);
        state.rows = reportToRows(parsed);
        state.showPaste = false;
        addLog(`Loaded ${state.rows.length} row(s) from clipboard JSON.`);
        render();
      } catch (err) {
        const blocked = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        const hint = blocked
          ? 'the browser blocked the clipboard read, so paste the report by hand with "Paste JSON"'
          : 'try "Paste JSON" if the clipboard is empty';
        setError(`Clipboard paste failed: ${hint} (${err.message}).`);
      }
    });

    els.btnSyncDetails.addEventListener('click', syncMissingNativeDetails);
    els.btnToggleProcessed.addEventListener('click', () => {
      state.showProcessed = !state.showProcessed;
      render();
    });

    els.filterPills.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.dataset.filter;
        if (state.filter === 'all') state.statusFilter = null;
        render();
      });
    });

    els.statusPills.forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.status;
        state.statusFilter = state.statusFilter === next ? null : next;
        render();
      });
    });

    els.btnTogglePaste.addEventListener('click', () => {
      state.showPaste = !state.showPaste;
      render();
    });

    els.btnParseJson.addEventListener('click', () => {
      setError(null);
      try {
        const parsed = JSON.parse(els.pasteInput.value);
        state.rows = reportToRows(parsed);
        state.showPaste = false;
        addLog(`Loaded ${state.rows.length} row(s) from pasted JSON.`);
        render();
      } catch (err) {
        setError(`Invalid JSON: ${err.message}`);
      }
    });

    els.checkAll.addEventListener('change', (e) => {
      const checked = e.target.checked;
      state.rows.forEach((r) => {
        if (!matchesImportFilters(r)) return;
        r.selected = checked;
      });
      render();
    });

    els.btnTestOne.addEventListener('click', () => {
      const queue = state.rows.filter((r) => r.selected && r.status !== 'added');
      runFillRows(queue.slice(0, 1));
    });
    els.btnFillAll.addEventListener('click', () => {
      const queue = state.rows.filter((r) => r.selected && r.status !== 'added');
      runFillRows(queue);
    });

    const requestStop = () => {
      if (!state.running || abortRequested) return;
      abortRequested = true;
      state.stopRequested = true;
      addLog('Stop requested; aborting after the current ADF step.');
      render();
    };
    els.btnStopMyhr.addEventListener('click', requestStop);
    els.btnStopImport.addEventListener('click', requestStop);

    els.btnReset.addEventListener('click', () => {
      state.rows.forEach((r) => {
        r.status = 'pending';
        r.error = null;
      });
      setError(null);
      render();
    });
    els.btnToggleLogs.addEventListener('click', () => {
      state.showLogs = !state.showLogs;
      render();
    });

    // Re-render In MyHR tab whenever Oracle ADF updates table3::db
    const tableObserver = new MutationObserver(() => {
      if (!state.running) {
        syncNativeVisibility();
        renderMyhrTab();
      }
    });
    const ahCt = document.querySelector('[id$=":AT3:_ATp::_ahCt"]');
    if (ahCt) {
      tableObserver.observe(ahCt, { childList: true, subtree: true });
    }

    readStorageKey(STORAGE_KEY_HIDE_NATIVE).then((stored) => {
      if (typeof stored === 'boolean') {
        state.hideNativeTable = stored;
      }
      render();
    });
  }

  // Test-only hooks: let unit tests drive the Stop flag without the panel UI.
  const testHooks = {
    requestStop() {
      abortRequested = true;
    },
    clearStop() {
      abortRequested = false;
      stopChecksEnabled = true;
    },
    isStopRequested() {
      return abortRequested;
    },
  };

  if (isBrowserRuntime()) {
    const observer = new MutationObserver(() => {
      if (!document.getElementById(HOST_ID) && isTargetPage()) {
        mountPanel();
      }
    });

    observer.observe(document.documentElement, { childList: true, subtree: true });
    mountPanel();
    applyPanelHeight();
    window.addEventListener('resize', schedulePanelHeight);
    window.addEventListener('scroll', schedulePanelHeight, true);
    // ADF lays out its containers after load, so re-measure once the page settles.
    [250, 1000, 2500].forEach((delay) => setTimeout(applyPanelHeight, delay));
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      // constants
      PLAN_STANDBY,
      PLAN_OVERTIME,
      // pure mappers and formatters
      normalizeText,
      isoToMyhrDate,
      myhrDateToIso,
      weekdayFromDate,
      formatHours,
      allowanceOptionLabel,
      classifyRowKind,
      reportToRows,
      matchPlanOption,
      matchContributionOption,
      // row filtering and counting
      importRowStatusBucket,
      matchesImportFiltersFor,
      countImportStatuses,
      sumHoursByKind,
      // DOM readers and actions
      readNativeMyhrRows,
      getNativeRowKeys,
      deleteNativeRow,
      inspectNativeRowDetails,
      fillSingleRowInMyHr,
      // async / abort plumbing
      abortableSleep: sleep,
      isStopAbort,
      throwIfAborted,
      installBridgeListener,
      isBrowserRuntime,
      // cross-browser WebExtension API
      getExtensionApi,
      readStorageKey,
      writeStorageValues,
      getExtensionVersion,
      __test: testHooks,
    };
  }
})();
