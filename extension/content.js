(() => {
  const HOST_ID = 'duty-tracker-myhr-host';
  const STORAGE_KEY_HIDE_NATIVE = 'dutyTrackerHideNative';
  const SESSION_KEY_ROW_CACHE = 'dutyTrackerMyhrRowCache_v1';

  const PLAN_STANDBY = 'NL Allowances - Standby allowance';
  const PLAN_OVERTIME = 'NL Overtime Hours';

  let bridgeSeq = 0;
  const bridgePending = new Map();
  const bridgeWaitCancellers = new Set();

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
      // Fail closed: only this window, this origin, and a real boolean verdict count.
      if (event.source !== window) return;
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || data.source !== 'duty-tracker-adf') return;
      if (data.type !== 'ADF_SYNC_REPLY') return;
      if (typeof data.synced !== 'boolean') return;
      if (data.id === undefined || data.id === null) return;
      const resolver = bridgePending.get(data.id);
      if (resolver) {
        bridgePending.delete(data.id);
        resolver({ synced: data.synced, unavailable: data.unavailable === true });
      }
    });
  }

  if (isBrowserRuntime()) {
    installBridgeListener();
  }

  function checkAdfSynced() {
    return new Promise((resolve) => {
      const id = ++bridgeSeq;
      let timer = null;
      const finish = (reply) => {
        if (timer) clearTimeout(timer);
        timer = null;
        bridgePending.delete(id);
        bridgeWaitCancellers.delete(cancel);
        resolve(reply);
      };
      // Stop cancels the wait instead of leaving the panel blocked for the full reply timeout.
      const cancel = () => finish({ synced: false, unavailable: false, cancelled: true });
      bridgeWaitCancellers.add(cancel);
      timer = setTimeout(() => {
        timer = null;
        // A timeout is never "synced". Answering true there is what let a broken bridge look healthy.
        finish({ synced: false, unavailable: true });
      }, 1500);
      bridgePending.set(id, finish);
      window.postMessage(
        { source: 'duty-tracker-ext', type: 'CHECK_ADF_SYNC', id },
        window.location.origin
      );
    });
  }

  function cancelBridgeWaits() {
    bridgeWaitCancellers.forEach((cancel) => cancel());
    bridgeWaitCancellers.clear();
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

  // A failure after the MyHR OK click is not retryable: MyHR may already hold the row, so a
  // second Fill would submit the same contribution again. Mark it and keep it out of the queue.
  function markUnconfirmed(err) {
    const wrapped = err instanceof Error ? err : new Error(String(err));
    wrapped.unconfirmed = true;
    return wrapped;
  }

  function isUnconfirmedError(err) {
    return Boolean(err) && err.unconfirmed === true;
  }

  function classifyFillFailure(err) {
    if (isStopAbort(err)) return 'stop';
    if (isUnconfirmedError(err)) return 'unconfirmed';
    return 'error';
  }

  // Reset returns rows to Pending, but an unconfirmed row may already exist in MyHR: keep it where
  // the user left it until they reconcile the contribution themselves ("In MyHR" / "Not in MyHR").
  function resetRowsForRetry(rows) {
    (rows || []).forEach((row) => {
      if (row.status === 'unconfirmed') return;
      row.status = 'pending';
      row.error = null;
    });
    return rows;
  }

  // Last line of defence: an unconfirmed row may already be in MyHR, so no caller (button,
  // per-row Add or a stale render) may hand it to Fill again.
  function withoutUnconfirmedRows(rows) {
    return (rows || []).filter((row) => row.status !== 'unconfirmed');
  }

  /** One contribution: plan, option, date and hours identify the same row in MyHR. */
  function contributionKey(row) {
    const candidate = row || {};
    return [
      normalizeText(candidate.plan),
      normalizeText(candidate.optionLabel),
      myhrDateToIso(candidate.myhrDate || candidate.date),
      formatHours(candidate.hours),
    ].join('|');
  }

  /**
   * A fresh import replaces the queue, but a contribution left unconfirmed may already exist in
   * MyHR. Pasting the same report again must not turn that contribution back into ordinary
   * Pending work, or Fill and per-row Add would stage it a second time. Matching rows keep their
   * unconfirmed state until the user reconciles them; unrelated rows load normally.
   */
  function mergeUnconfirmedRows(previousRows, importedRows) {
    const unresolved = new Map();
    (previousRows || []).forEach((row) => {
      if (row.status !== 'unconfirmed') return;
      unresolved.set(contributionKey(row), row);
    });

    return (importedRows || []).map((row) => {
      const previous = unresolved.get(contributionKey(row));
      if (!previous) return row;
      row.status = 'unconfirmed';
      row.error = previous.error || row.error;
      return row;
    });
  }

  /**
   * The user checked MyHR and answered the one question the panel cannot: is this contribution
   * already there? `added` records it, so Fill and per-row Add never stage it a second time;
   * `pending` releases it as ordinary work. Any other outcome is refused, because guessing here is
   * exactly how a duplicate row gets staged.
   */
  function reconcileRow(row, outcome) {
    if (!row) return row;
    if (outcome !== 'added' && outcome !== 'pending') {
      throw new Error(`Unknown reconcile outcome: ${String(outcome)}`);
    }
    row.status = outcome;
    row.error = null;
    return row;
  }

  function throwIfAborted() {
    if (!stopChecksEnabled || !abortRequested) return;
    throw createStopAbort();
  }

  // Every MyHR-mutating operation starts from a clean Stop state. A Stop requested during one
  // operation must never abort the next one, and Delete does not run through the fill/read
  // runners' finally blocks, so it needs the same reset.
  function beginMyhrOperation() {
    abortRequested = false;
    stopChecksEnabled = true;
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

  // Every dynamic value that reaches innerHTML goes through here first.
  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // MyHR's Save, Continue and Submit are the user's decisions, never ours. \b also catches the
  // labels ADF writes with trailing punctuation, such as `Continue…` or `Save!`.
  const UNSAFE_NATIVE_TARGET = /\b(save|continue|submit)\b/i;

  function nativeLabelText(el) {
    if (!el) return '';
    const attr = (name) =>
      typeof el.getAttribute === 'function' ? el.getAttribute(name) : null;
    return [el.textContent, el.value, attr('title'), attr('aria-label')]
      .filter((value) => typeof value === 'string' && value !== '')
      .join(' ');
  }

  function assertSafeNativeTarget(el) {
    if (!el) throw new Error('Refusing to click: the native target is missing');
    const match = UNSAFE_NATIVE_TARGET.exec(nativeLabelText(el));
    if (match) {
      throw new Error(
        `Refusing to click "${match[1]}": MyHR Save, Continue and Submit are never clicked automatically`
      );
    }
    return el;
  }

  function clickNative(el) {
    assertSafeNativeTarget(el);
    el.click();
  }

  function clickElement(el) {
    assertSafeNativeTarget(el);
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
    el.click();
  }

  async function waitForAdfSync(timeoutMs = 15000) {
    const start = Date.now();
    await sleep(120);
    let consecutiveSynced = 0;
    let consecutiveUnavailable = 0;
    while (Date.now() - start < timeoutMs) {
      throwIfAborted();
      const reply = await checkAdfSynced();
      // Stop can land during the bridge wait. Re-check before the reply is classified, so a
      // cancelled wait never counts towards the unavailable streak.
      throwIfAborted();
      if (reply.cancelled) continue;
      if (reply.unavailable) {
        // A missing or mute bridge is not a green light: count it and stop after a short streak.
        consecutiveSynced = 0;
        consecutiveUnavailable += 1;
        if (consecutiveUnavailable >= 3) {
          throw new Error(
            'Oracle ADF sync bridge is unavailable, so MyHR state is unverified. Check MyHR before retrying.'
          );
        }
      } else {
        consecutiveUnavailable = 0;
        if (reply.synced) {
          consecutiveSynced += 1;
          if (consecutiveSynced >= 2) return true;
        } else {
          consecutiveSynced = 0;
        }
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

  // Answers null when table3::db is absent. A remove-and-refresh delete must distinguish "table
  // momentarily missing" from "row gone", or it reports a false success and drops the cached
  // date/hours of a row that still exists.
  function getNativeRowKeysStrict() {
    const db = document.querySelector('[id$=":AT3:_ATp:table3::db"]');
    if (!db) return null;
    return new Set(
      Array.from(db.querySelectorAll('tr[_afrrk]')).map((tr) => tr.getAttribute('_afrrk'))
    );
  }

  function reportToRows(data) {
    if (Array.isArray(data)) {
      return data.map((item, idx) => {
        const plan = item.plan || PLAN_STANDBY;
        const optionLabel = item.option || item.optionLabel || '';
        // requireRowDate accepts date or myhrDate, so resolve once for all three fields.
        const date = item.date || item.myhrDate || '';
        return {
          id: `custom-${idx}`,
          kind: classifyRowKind(plan, optionLabel),
          date,
          myhrDate: isoToMyhrDate(date),
          dayLabel: item.dayLabel || weekdayFromDate(date),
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
      // A midnight handover arrives as "0.0000": no hours means no MyHR row for that day.
      if (Number(line.hours) === 0) return;
      const isSundayHoliday = line.rateType === 'SUNDAY_HOLIDAY';
      // requireRowDate accepts date or myhrDate, so the mapper must resolve the same way or the
      // validated date is dropped and Fill writes an empty date into MyHR.
      const date = line.date || line.myhrDate;
      rows.push({
        id: `standby-${idx}-${date}`,
        kind: 'standby',
        date,
        myhrDate: isoToMyhrDate(date),
        dayLabel: line.dayLabel ? line.dayLabel.slice(0, 3) : weekdayFromDate(date),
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
      const date = line.date || line.myhrDate;
      rows.push({
        id: `overtime-${idx}-${date}-${isAllowance ? pct : 'base'}`,
        kind: isAllowance ? 'allowance' : 'overtime',
        date,
        myhrDate: isoToMyhrDate(date),
        dayLabel: weekdayFromDate(date),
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
    // An unconfirmed row is a warning the user must reconcile, so it lives with the errors.
    if (row.status === 'error' || row.status === 'unconfirmed') return 'error';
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

  /**
   * The one answer both the buttons and the Fill run use: rows the user can currently see,
   * has selected, and that still need filling. Filtering to Overtime therefore never fills a
   * hidden, still-checked Standby row.
   */
  function getFillableRows(rows, { filter = 'all', statusFilter = null } = {}) {
    return (rows || []).filter(
      (row) =>
        row.selected === true &&
        matchesImportFiltersFor(row, filter, statusFilter) &&
        row.status !== 'added' &&
        row.status !== 'filling' &&
        // Post-OK failures may already exist in MyHR: never re-send them automatically.
        row.status !== 'unconfirmed'
    );
  }

  const STANDBY_RATE_TYPES = new Set(['WEEKDAY_SATURDAY', 'SUNDAY_HOLIDAY']);
  const SUPPORTED_PLANS = new Set([PLAN_STANDBY, PLAN_OVERTIME]);

  function isPlainObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  function validCalendarDate(year, month, day) {
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const probe = new Date(Date.UTC(year, month - 1, day));
    return (
      probe.getUTCFullYear() === year &&
      probe.getUTCMonth() === month - 1 &&
      probe.getUTCDate() === day
    );
  }

  /** The canonical ISO date, or '' when the value is not a real `YYYY-MM-DD` / `DD-MM-YYYY` date. */
  function parseImportDate(value) {
    const text = String(value ?? '').trim();
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (iso && validCalendarDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))) return text;
    const dmy = /^(\d{2})-(\d{2})-(\d{4})$/.exec(text);
    if (dmy && validCalendarDate(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]))) {
      return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    }
    return '';
  }

  function invalidPayload(message) {
    return new Error(`Invalid import payload: ${message}`);
  }

  function requireRowObject(item, where) {
    if (!isPlainObject(item)) {
      const found = item === null ? 'null' : Array.isArray(item) ? 'an array' : typeof item;
      throw invalidPayload(`${where} must be an object, got ${found}`);
    }
    return item;
  }

  function requireRowDate(item, where) {
    const raw = item.date ?? item.myhrDate;
    if (!parseImportDate(raw)) {
      throw invalidPayload(
        `${where} has an invalid date "${String(raw ?? '')}" (expected YYYY-MM-DD or DD-MM-YYYY)`
      );
    }
  }

  function requireRowHours(item, where, { allowZero = false } = {}) {
    const raw = item.hours;
    const isNumber = typeof raw === 'number';
    const isNumericText = typeof raw === 'string' && raw.trim() !== '';

    // A boolean or an object must never reach Number(): `true` would become 1 hour.
    if (!isNumber && !isNumericText) {
      throw invalidPayload(
        `${where} has invalid hours "${String(raw ?? '')}" (expected a number or a numeric string)`
      );
    }

    const hours = Number(raw);
    if (!Number.isFinite(hours) || (allowZero ? hours < 0 : hours <= 0)) {
      throw invalidPayload(
        `${where} has invalid hours "${String(raw)}" (expected ${
          allowZero ? 'zero or a positive number' : 'a number greater than 0'
        })`
      );
    }
    // A positive value that rounds to "0.00" would write zero hours into MyHR. Midnight handover
    // lines are exactly zero and are skipped when the rows are built, so only non-zero values fail.
    if (hours !== 0 && formatHours(hours) === '0.00') {
      throw invalidPayload(
        `${where} has hours "${String(raw)}" that format to 0.00 in MyHR (expected at least 0.01)`
      );
    }
  }

  /**
   * The rows `reportToRows` builds, refusing a payload that ends up with nothing to import. That
   * happens when every standby line is a zero-hour midnight handover: a valid report, but there is
   * no row to add in MyHR, and an empty queue would look like a successful load.
   */
  function mapValidatedRows(data) {
    const rows = reportToRows(data);

    if (rows.length === 0) {
      throw invalidPayload('the payload has no rows with hours above zero');
    }

    return rows;
  }

  /**
   * Validates a pasted payload completely before anything replaces the queue, then returns the rows
   * `reportToRows` builds. It throws naming the first bad row and field, and the caller leaves the
   * previous queue untouched because nothing is assigned until this returns.
   */
  function validateImportPayload(data) {
    if (Array.isArray(data)) {
      if (data.length === 0) throw invalidPayload('the array contains no rows');

      data.forEach((item, idx) => {
        const where = `row ${idx + 1}`;
        requireRowObject(item, where);
        if (item.plan !== undefined && item.plan !== null && !SUPPORTED_PLANS.has(item.plan)) {
          throw invalidPayload(
            `${where} has unsupported plan "${String(item.plan)}" (expected "${PLAN_STANDBY}" or "${PLAN_OVERTIME}")`
          );
        }
        requireRowDate(item, where);
        requireRowHours(item, where);
      });

      return mapValidatedRows(data);
    }

    if (!isPlainObject(data)) {
      const found = data === null ? 'null' : typeof data;
      throw invalidPayload(
        `expected an object with standbyLines/overtimeLines arrays or an array of rows, got ${found}`
      );
    }

    const hasStandby = Array.isArray(data.standbyLines);
    const hasOvertime = Array.isArray(data.overtimeLines);
    if (!hasStandby && !hasOvertime) {
      throw invalidPayload('the object has no standbyLines or overtimeLines array');
    }

    if (hasStandby) {
      data.standbyLines.forEach((line, idx) => {
        const where = `standbyLines[${idx}]`;
        requireRowObject(line, where);
        requireRowDate(line, where);
        // A midnight handover is a real line at "0.0000": it is skipped when the rows are built,
        // but it is still a valid number, never a negative or a malformed value.
        requireRowHours(line, where, { allowZero: true });
        if (!STANDBY_RATE_TYPES.has(line.rateType)) {
          throw invalidPayload(
            `${where} has unknown rateType "${String(line.rateType ?? '')}" (expected WEEKDAY_SATURDAY or SUNDAY_HOLIDAY)`
          );
        }
      });
    }

    if (hasOvertime) {
      data.overtimeLines.forEach((line, idx) => {
        const where = `overtimeLines[${idx}]`;
        requireRowObject(line, where);
        requireRowDate(line, where);
        requireRowHours(line, where);
        // `"false"` must not coerce to true: the flag decides whether a percentage is required.
        if (line.isAllowanceEntry !== undefined && typeof line.isAllowanceEntry !== 'boolean') {
          throw invalidPayload(
            `${where} has invalid isAllowanceEntry "${String(line.isAllowanceEntry)}" (expected a boolean)`
          );
        }
        if (line.isAllowanceEntry === true) {
          const pct = Number(line.allowancePercentage);
          if (
            line.allowancePercentage === null ||
            line.allowancePercentage === undefined ||
            !Number.isFinite(pct) ||
            pct <= 0
          ) {
            throw invalidPayload(`${where} is an allowance entry without a valid allowancePercentage`);
          }
        }
      });
    }

    return mapValidatedRows(data);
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

  /** Every percentage an option label carries, as numbers, so `50%` never matches `150%`. */
  function optionPercentages(text) {
    const matches = normalizeText(text).match(/\d+(?:[.,]\d+)?\s*%/g) || [];
    return matches.map((token) => Number(token.replace(/[^\d.,]/g, '').replace(',', '.')));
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
      const samePct = nonEmpty.filter((o) => optionPercentages(o.text).includes(pctNum));
      const exactAll = samePct.find((o) => {
        const t = normalizeText(o.text);
        return t.includes('overtime all') || t.includes('extra hours');
      });
      if (exactAll) return exactAll;
      return samePct[0];
    }

    // An explicit option is a contract: selecting base overtime instead would stage the wrong
    // contribution. Only an import that omits the option may default to `Overtime hours`.
    const explicit = normalizeText(row.optionLabel);
    if (!explicit) {
      return nonEmpty.find((o) => normalizeText(o.text) === 'overtime hours');
    }
    return nonEmpty.find((o) => normalizeText(o.text) === explicit);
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

  /**
   * The Cancel/Close control of the contribution dialog. Scoped to the dialog ids ADF renders
   * (`d2`, `dialog1`) and to the popup that owns the entry fields, so a page-level `::cancel`
   * match somewhere else can never dismiss the wrong thing.
   */
  function findDialogCancelButton(dateInput = null) {
    for (const suffix of [':AT3:_ATp:d2::cancel', ':dialog1::cancel', ':dialog1::close']) {
      const btn = document.querySelector(`[id$="${suffix}"]`);
      if (btn && isVisible(btn)) return btn;
    }

    const anchor = dateInput || document.querySelector('[id$=":screenEntryValueDate::content"]');
    const popup =
      (anchor && typeof anchor.closest === 'function'
        ? anchor.closest('[id*="dialog"], [role="dialog"], [id$="::pop"]')
        : null) ||
      document.querySelector('[id$=":dialog1"]') ||
      document.querySelector('[id$=":AT3:_ATp:d2"]');
    if (!popup) return null;

    return (
      Array.from(popup.querySelectorAll('button, a')).find(
        (el) => isVisible(el) && /^(cancel|close)$/i.test(normalizeText(el.textContent))
      ) || null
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
    // Snapshot the baseline strictly: an empty baseline from a missing table would make every
    // existing row look new. Fail before touching MyHR.
    const keysBefore = getNativeRowKeysStrict();
    if (!keysBefore) {
      throw new Error(
        'MyHR contributions table is unavailable, so the row baseline is unknown. Reload MyHR and retry.'
      );
    }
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
    // Past this point the row is committed, so keep stop checks off. A failure here is not
    // retryable: MyHR may already hold the row, and a second Fill would submit it again.
    stopChecksEnabled = false;
    try {
      await waitForElementGone(
        () => document.querySelector('[id$=":AT3:_ATp:soc3::content"]'),
        { label: 'Manage Contributions dialog' }
      );
      await waitForAdfSync();

      // ADF can refresh table3::db slightly after the dialog closes, so poll for the new row key
      // instead of checking once. Strict reads fail closed: a missing table is never "no new row".
      const pollStart = Date.now();
      let addedKey = null;
      let confirmedKeys = null;
      while (Date.now() - pollStart < 5000) {
        const keys = getNativeRowKeysStrict();
        if (keys) {
          confirmedKeys = keys;
          addedKey = Array.from(keys).find((k) => !keysBefore.has(k)) || null;
          if (addedKey) break;
        }
        await sleep(150);
      }

      // Closing the dialog is not proof of a new row. Without a new _afrrk and a higher row count
      // the row is not marked added, and the batch stops so the user can look at MyHR themselves.
      if (!confirmedKeys) {
        throw new Error(
          `MyHR contributions table is unavailable, so the new row for ${row.myhrDate} ` +
            `(${row.optionLabel}, ${row.hours}h) could not be confirmed.`
        );
      }
      if (!addedKey || confirmedKeys.size <= keysBefore.size) {
        throw new Error(
          `MyHR did not confirm a new row for ${row.myhrDate} (${row.optionLabel}, ${row.hours}h). ` +
            'Verify MyHR before retrying.'
        );
      }

      log(`Added ${row.myhrDate} | ${row.optionLabel} | ${row.hours}h (row #${addedKey})`);
      return addedKey;
    } catch (err) {
      throw markUnconfirmed(err);
    } finally {
      stopChecksEnabled = true;
    }
  }

  // Escape dismisses ADF dialogs without applying their values, which is the only safe way to
  // close a popup that offers no Cancel.
  function pressEscapeKey(target) {
    if (!target || typeof target.dispatchEvent !== 'function') return;
    for (const type of ['keydown', 'keyup']) {
      target.dispatchEvent(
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
  }

  async function closeOpenAdfDialogs(log, { closeTimeoutMs = 6000 } = {}) {
    const wasEnabled = stopChecksEnabled;
    stopChecksEnabled = false;
    try {
      const dateInputFinder = () => document.querySelector('[id$=":screenEntryValueDate::content"]');
      // The popup can be identified by its date field, its plan control, or its Cancel button.
      // Watching only the date field reports "closed" while the soc3 Plan dialog is still open.
      const dialogOpenFinder = () => {
        const dateInput = dateInputFinder();
        if (dateInput && isVisible(dateInput)) return dateInput;
        const planControl = document.querySelector('[id$=":AT3:_ATp:soc3::content"]');
        if (planControl && isVisible(planControl)) return planControl;
        const cancel = findDialogCancelButton();
        return cancel && isVisible(cancel) ? cancel : null;
      };
      // Clicking Cancel is a request, not proof. Only claim the dialog is gone once the element
      // that identified it has actually disappeared; otherwise the next Fill can reuse stale edits.
      const verifyClosed = async () => {
        try {
          await waitForElementGone(dialogOpenFinder, {
            label: 'half-filled MyHR dialog',
            timeoutMs: closeTimeoutMs,
          });
          return true;
        } catch {
          return false;
        }
      };
      const dismiss = (dialogEl) => {
        const cancel = findDialogCancelButton();
        if (cancel && isVisible(cancel)) {
          clickElement(cancel);
          return 'Closed';
        }
        const target = dateInputFinder() || dialogEl;
        if (!target) return null;
        pressEscapeKey(target);
        return 'Dismissed';
      };

      let action = dismiss(dialogOpenFinder());
      if (action) {
        const closed = await verifyClosed();
        log(
          closed
            ? `${action} the half-filled MyHR dialog.`
            : 'The half-filled MyHR dialog is still open. Close it in MyHR before filling another row.'
        );
      }
      try {
        await waitForAdfSync(8000);
      } catch (err) {
        // The sync verdict is for the log only: it must not skip the late-dialog check below.
        log(`Cleanup note: ${err instanceof Error ? err.message : String(err)}`);
      }

      // ADF can open the entry dialog after the sync settles. If nothing was visible when cleanup
      // started, look again so a late dialog is not left behind the idle panel.
      if (!action) {
        const lateDialog = dialogOpenFinder();
        if (lateDialog) {
          action = dismiss(lateDialog);
          const closed = await verifyClosed();
          log(
            closed
              ? 'Closed a dialog that opened during Stop cleanup.'
              : 'A dialog opened during Stop cleanup and is still open. Close it in MyHR before filling another row.'
          );
        }
      }
    } catch (err) {
      log(`Cleanup note: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      stopChecksEnabled = wasEnabled;
    }
  }

  async function inspectNativeRowDetails(afrrk, log, { closeTimeoutMs = 6000 } = {}) {
    throwIfAborted();
    const updLink = document.querySelector(`[id$=":AT3:_ATp:table3:${afrrk}:cil1"]`);
    if (!updLink) throw new Error(`Update link for row #${afrrk} not found`);

    // Plain .click() only: clickElement's synthetic mousedown/mouseup pair can
    // double-activate ADF's client behavior and open/close the popup immediately.
    clickNative(updLink);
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

    const cancelBtn = findDialogCancelButton(dateEl);
    const dateInputFinder = () => document.querySelector('[id$=":screenEntryValueDate::content"]');

    if (cancelBtn) {
      clickElement(cancelBtn);
    } else if (dateInputFinder()) {
      // Some row detail popups (e.g. table3:<n>:dialog1) only expose OK, which would
      // re-apply the values. Escape dismisses them without touching the data.
      pressEscapeKey(dateEl || document.body);
    }

    if (dateInputFinder()) {
      try {
        await waitForElementGone(dateInputFinder, {
          label: `Row #${afrrk} detail popup`,
          timeoutMs: closeTimeoutMs,
        });
      } catch {
        // A popup still on screen would make the next inspection read this row's date and hours
        // instead of the next row's. Stop the batch and let the user close it.
        stopChecksEnabled = true;
        throw new Error(
          `Row #${afrrk} detail popup is still open. Close it in MyHR before reading another row.`
        );
      }
      // The popup is gone, so a slow or failed sync is a note for the log, not a stuck popup: keep
      // reading the batch instead of blaming a popup that already closed.
      try {
        await waitForAdfSync();
      } catch (err) {
        log(`Row #${afrrk} read note: ${err instanceof Error ? err.message : String(err)}`);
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
    clickNative(delLink);
    await waitForElement(
      () => document.querySelector('[id$=":AT3:d3::ok"]'),
      { label: 'Delete Compensation OK button' }
    );
    await waitForAdfSync();

    // The confirmation dialog can carry a "delete recurrences" style radio that
    // must be selected before OK actually submits the row for deletion.
    const delRb = document.querySelector('[id$=":AT3:deleteRB::content"]');
    if (delRb && !delRb.disabled && !delRb.checked) {
      clickNative(delRb);
      await waitForAdfSync();
    }

    // ADF can re-render the dialog during sync, so re-query the button right before clicking it.
    const okBtn = document.querySelector('[id$=":AT3:d3::ok"]');
    if (!okBtn) throw new Error('Delete Compensation OK button disappeared after sync');
    clickNative(okBtn);

    // Past this point MyHR has received the delete: Stop must not abort verification, or the panel
    // would release while state.rowCache still describes a row that is already gone.
    stopChecksEnabled = false;
    try {
      await waitForElementGone(
        () => document.querySelector('[id$=":AT3:d3::ok"]'),
        { label: 'Delete Compensation dialog' }
      );
      await waitForAdfSync();

      // The dialog closing is not proof of deletion: ADF tears the popup down client-side before
      // the server confirms. Wait for the row key to disappear, and treat a missing table as
      // unconfirmed rather than as an empty table.
      const pollStart = Date.now();
      let lastPollSawTable = false;
      while (Date.now() - pollStart < confirmTimeoutMs) {
        const keys = getNativeRowKeysStrict();
        lastPollSawTable = keys !== null;
        if (keys) {
          if (!keys.has(String(afrrk))) {
            log(`Deleted MyHR row #${afrrk}.`);
            return;
          }
        }
        // A transiently missing table is a refresh, not a deletion: keep polling.
        await sleep(pollMs);
      }
      if (!lastPollSawTable) {
        throw new Error(
          `MyHR contributions table is unavailable while confirming the delete of row #${afrrk}; deletion is unconfirmed`
        );
      }
      throw new Error(`MyHR row #${afrrk} was still present after delete`);
    } finally {
      stopChecksEnabled = true;
    }
  }

  /**
   * Closes Delete's confirmation without clicking OK. Stop can land after the dialog opened, and
   * leaving it on screen would let the next click confirm a delete the user stopped.
   *
   * Answers what actually happened, so a caller never reports a close that did not happen:
   * `closed` (a dialog was found and is gone), `absent` (nothing was on screen, even after the
   * brief late-dialog re-check) or `open` with a warning.
   */
  async function closeDeleteConfirmation({ closeTimeoutMs = 6000, lateSyncTimeoutMs = 2000 } = {}) {
    const dialogOpen = () => document.querySelector('[id$=":AT3:d3::ok"]');
    const wasEnabled = stopChecksEnabled;
    stopChecksEnabled = false;
    const stillOpen = () => ({
      status: 'open',
      warning: 'Delete was stopped, but the MyHR delete confirmation is still open. Close it in MyHR.',
    });
    const verifyClosed = async () => {
      try {
        await waitForElementGone(dialogOpen, {
          label: 'Delete Compensation dialog',
          timeoutMs: closeTimeoutMs,
        });
        return true;
      } catch {
        return false;
      }
    };
    const dismiss = () => {
      if (!dialogOpen()) return false;
      const cancel = [':AT3:d3::cancel', ':AT3:d3::close']
        .map((suffix) => document.querySelector(`[id$="${suffix}"]`))
        .find((btn) => btn && isVisible(btn));
      if (cancel) clickNative(cancel);
      else pressEscapeKey(document.body);
      return true;
    };
    try {
      if (dismiss()) return (await verifyClosed()) ? { status: 'closed' } : stillOpen();

      // ADF can open the confirmation after Stop was handled. Wait for the page to settle and look
      // again, exactly as the half-filled-dialog cleanup does, so a late dialog is not left behind.
      try {
        await waitForAdfSync(lateSyncTimeoutMs);
      } catch {
        // The sync verdict only paces the re-check; it must not skip it.
      }
      if (!dismiss()) return { status: 'absent' };

      return (await verifyClosed()) ? { status: 'closed' } : stillOpen();
    } finally {
      stopChecksEnabled = wasEnabled;
    }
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

    // Bumped on every fill start and every import attempt: a clipboard read that lands after
    // either one is stale and must not replace the queue.
    let importGeneration = 0;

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
        tr.row-unconfirmed { background: #fffbeb; }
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
        .status-unconfirmed { color: #b45309; font-weight: 600; }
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
        <span class="chip">New rows: <strong>${escHtml(newRows.length)}</strong></span>
        <span class="chip">Standby: <strong>${escHtml(standbyHours.toFixed(2))}h</strong></span>
        <span class="chip">Overtime: <strong>${escHtml(overtimeHours.toFixed(2))}h</strong></span>
        <span class="chip">Allowance: <strong>${escHtml(allowanceHours.toFixed(2))}h</strong></span>
        ${missingCount > 0 ? `<span class="chip warn">${escHtml(missingCount)} row(s) missing hidden date/hours</span>` : ''}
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
          ? `<strong>${escHtml(row.dutyDate)}</strong>`
          : `<span class="muted" title="Hidden by MyHR; click Read hidden dates &amp; hours">Hidden</span>`;

        const hoursHtml = row.hours
          ? escHtml(row.hours)
          : `<span class="muted" title="Hidden by MyHR; click Read hidden dates &amp; hours">?</span>`;

        tr.dataset.afrrk = String(row.afrrk);
        tr.innerHTML = `
          <td>${dateHtml}</td>
          <td>${row.dayLabel ? escHtml(row.dayLabel) : '<span class="muted">-</span>'}</td>
          <td><span class="pill ${pillClass}">${escHtml(row.plan)}</span></td>
          <td>${escHtml(row.option)}</td>
          <td class="num">${hoursHtml}</td>
          <td><span class="${row.status === 'New' ? 'status-added' : 'status-pending'}">${escHtml(row.status)}</span></td>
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
            if (link) clickNative(link);
          });
        }

        const delBtn = tr.querySelector('[data-act="delete"]');
        if (delBtn) {
          delBtn.addEventListener('click', async () => {
            if (state.running) return;
            setError(null);
            // A Stop from a previous operation must not abort this Delete as soon as the
            // confirmation dialog opens.
            beginMyhrOperation();
            state.stopRequested = false;
            state.running = true;
            render();
            try {
              await deleteNativeRow(row.afrrk, addLog);
              delete state.rowCache[row.afrrk];
              saveRowCache(state.rowCache);
            } catch (err) {
              if (isStopAbort(err)) {
                // Stop before OK leaves Delete's confirmation on screen: close that exact dialog
                // without clicking OK, and report only what actually happened.
                const closed = await closeDeleteConfirmation();
                if (closed.status === 'closed') {
                  addLog('Stopped by user; closed the MyHR delete confirmation.');
                } else if (closed.status === 'absent') {
                  addLog('Stopped by user; MyHR showed no delete confirmation to close.');
                } else {
                  setError(closed.warning);
                }
              } else {
                setError(`Delete failed: ${err.message}`);
              }
            } finally {
              beginMyhrOperation();
              state.stopRequested = false;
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

      const fillable = getFillableRows(state.rows, {
        filter: state.filter,
        statusFilter: state.statusFilter,
      });
      els.btnTestOne.disabled = state.running || fillable.length === 0;
      els.btnFillAll.disabled = state.running || fillable.length === 0;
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
        <span class="chip">Selected: <strong>${escHtml(state.rows.filter((r) => r.selected).length)}/${escHtml(state.rows.length)}</strong></span>
        <span class="chip">Standby: <strong>${escHtml(standbyHours.toFixed(2))}h</strong></span>
        <span class="chip">Overtime: <strong>${escHtml(overtimeHours.toFixed(2))}h</strong></span>
        <span class="chip">Allowance: <strong>${escHtml(allowanceHours.toFixed(2))}h</strong></span>
        <span class="chip">Added: <strong>${escHtml(addedCount)}</strong></span>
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
        tr.setAttribute('data-row-id', row.id);
        if (row.status === 'added') tr.className = 'row-added';
        else if (row.status === 'filling') tr.className = 'row-filling';
        else if (row.status === 'error') tr.className = 'row-error';
        else if (row.status === 'unconfirmed') tr.className = 'row-unconfirmed';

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
                : row.status === 'unconfirmed'
                  ? 'Unconfirmed'
                  : 'Pending';

        tr.innerHTML = `
          <td><input type="checkbox" ${row.selected ? 'checked' : ''} ${state.running ? 'disabled' : ''} /></td>
          <td><strong>${escHtml(row.myhrDate)}</strong></td>
          <td>${escHtml(row.dayLabel)}</td>
          <td><span class="pill ${pillClass}">${escHtml(row.plan)}</span></td>
          <td>${escHtml(row.optionLabel)}${row.capped ? ' <small style="color:#64748b;">(capped)</small>' : ''}</td>
          <td class="num">${escHtml(row.hours)}</td>
          <td class="status-${row.status}" title="${row.error ? escHtml(row.error) : ''}">${escHtml(statusLabel)}</td>
          <td>
            <div class="actions-cell">
              <button class="sm" data-act="add-one" ${state.running || row.status === 'unconfirmed' ? 'disabled' : ''}${row.status === 'unconfirmed' ? ' title="Check MyHR first: this row may already be added"' : ''}>${row.status === 'added' ? 'Re-add' : 'Add'}</button>
              ${row.status === 'unconfirmed' ? `<button class="sm" data-act="reconcile-added" ${state.running ? 'disabled' : ''} title="Only after you checked MyHR: the contribution is already there, so never fill it again">In MyHR</button><button class="sm" data-act="reconcile-pending" ${state.running ? 'disabled' : ''} title="Only after you checked MyHR: the contribution is missing, so filling it again is safe">Not in MyHR</button>` : ''}
            </div>
          </td>
        `;

        tr.querySelector('input[type="checkbox"]').addEventListener('change', (e) => {
          row.selected = e.target.checked;
          const rowId = row.id;
          // render() rebuilds the table body, so the focused checkbox is destroyed. Put focus back
          // on the replacement row or keyboard users cannot Tab to the next one.
          render();
          focusImportRow(rowId);
        });

        tr.querySelector('[data-act="add-one"]').addEventListener('click', () => {
          if (row.status === 'unconfirmed') return;
          runFillRows([row]);
        });

        const reconcileAddedBtn = tr.querySelector('[data-act="reconcile-added"]');
        if (reconcileAddedBtn) {
          reconcileAddedBtn.addEventListener('click', () => {
            if (state.running) return;
            // Only the user can reconcile a contribution: they looked at MyHR and found the row.
            // Recording it as Added stops Fill and per-row Add from staging a duplicate.
            reconcileRow(row, 'added');
            addLog(
              `Marked ${row.myhrDate} (${row.optionLabel}) as already in MyHR; it will not be filled again.`
            );
            setError(null);
            render();
          });
        }

        const reconcilePendingBtn = tr.querySelector('[data-act="reconcile-pending"]');
        if (reconcilePendingBtn) {
          reconcilePendingBtn.addEventListener('click', () => {
            if (state.running) return;
            // "Not in MyHR" is the user's answer that nothing was staged, so ordinary work resumes.
            reconcileRow(row, 'pending');
            addLog(
              `Marked ${row.myhrDate} (${row.optionLabel}) as not in MyHR; it is Pending again.`
            );
            setError(null);
            render();
          });
        }

        els.importTbody.appendChild(tr);
      });
    }

    function focusImportRow(rowId) {
      const target = Array.from(els.importTbody.querySelectorAll('tr')).find(
        (rowEl) => rowEl.getAttribute('data-row-id') === rowId
      );
      const input = target && target.querySelector('input[type="checkbox"]');
      if (input) input.focus();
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

    /**
     * Both import handlers replace the queue the same way: the payload is already validated, and
     * every contribution an earlier fill left unconfirmed keeps that state instead of coming back
     * as fresh Pending work.
     */
    function loadImportedRows(rows, sourceLabel) {
      state.rows = mergeUnconfirmedRows(state.rows, rows);
      const kept = state.rows.filter((row) => row.status === 'unconfirmed').length;
      state.showPaste = false;
      addLog(`Loaded ${state.rows.length} row(s) from ${sourceLabel}.`);
      if (kept > 0) {
        addLog(
          `${kept} unconfirmed row(s) stayed Unconfirmed: check MyHR, then use "In MyHR" or "Not in MyHR" before filling them again.`
        );
      }
      render();
    }

    async function runFillRows(toProcess) {
      setError(null);
      const requested = (toProcess || []).length;
      // Refuse unconfirmed rows here too: the buttons already disable them, but a stale render or
      // a programmatic caller must never re-submit a contribution that may already exist in MyHR.
      toProcess = withoutUnconfirmedRows(toProcess);
      if (toProcess.length !== requested) {
        addLog('Skipping unconfirmed row(s): check MyHR before filling them again.');
      }
      if (toProcess.length === 0) return;

      state.running = true;
      state.stopRequested = false;
      beginMyhrOperation();
      state.showLogs = true;
      importGeneration += 1;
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
            const failure = classifyFillFailure(err);
            if (failure === 'stop') {
              row.status = 'pending';
              row.error = null;
              await closeOpenAdfDialogs(addLog);
              addLog('Stopped by user.');
              break;
            }
            if (failure === 'unconfirmed') {
              // MyHR accepted OK but the new row could not be confirmed. Never retry it blindly:
              // the row is probably there, and a second Fill would duplicate the contribution.
              row.status = 'unconfirmed';
              row.error = err instanceof Error ? err.message : String(err);
              addLog(`UNCONFIRMED on ${row.myhrDate} (${row.optionLabel}): ${row.error}`);
              setError(
                `Check MyHR for ${row.myhrDate} (${row.optionLabel}) before filling again: it may already be added.`
              );
              render();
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
        beginMyhrOperation();
        state.stopRequested = false;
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
      beginMyhrOperation();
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
        beginMyhrOperation();
        state.stopRequested = false;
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
      if (state.running) {
        setError('A fill is running. Stop it or wait for it to finish before loading a new import.');
        return;
      }
      setError(null);
      importGeneration += 1;
      const myGeneration = importGeneration;
      try {
        if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
          throw new Error('this browser exposes no clipboard API');
        }
        const text = await navigator.clipboard.readText();
        // A fill that started during the read owns the queue now: say so, because the error banner
        // is the only place the user learns why nothing loaded. Checked before the generation
        // guard, since starting a fill also bumps the generation.
        if (state.running) {
          setError(
            'A fill started while the clipboard was being read. Nothing was loaded; try again when it finishes.'
          );
          return;
        }
        // The read is async: a later import already replaced the queue, so this answer is stale.
        // Stay silent instead of reporting "Nothing was loaded" against the newer import.
        if (myGeneration !== importGeneration) return;
        let parsed;
        try {
          parsed = JSON.parse(text);
        } catch (err) {
          throw new Error(`Invalid JSON: ${err.message}`, { cause: err });
        }
        // Validate first: a bad payload leaves the current queue exactly as it was.
        loadImportedRows(validateImportPayload(parsed), 'clipboard JSON');
      } catch (err) {
        // A late rejection from a superseded read is not this request's failure.
        if (myGeneration !== importGeneration) return;
        const blocked = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        const hint = blocked
          ? 'the browser blocked the clipboard read, so paste the report by hand with "Paste JSON"'
          : 'try "Paste JSON"';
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
      if (state.running) {
        setError('A fill is running. Stop it or wait for it to finish before loading a new import.');
        return;
      }
      setError(null);
      importGeneration += 1;
      let parsed;
      try {
        parsed = JSON.parse(els.pasteInput.value);
      } catch (err) {
        setError(`Invalid JSON: ${err.message}`);
        return;
      }
      try {
        // Validate first: a bad payload leaves the current queue exactly as it was.
        loadImportedRows(validateImportPayload(parsed), 'pasted JSON');
      } catch (err) {
        setError(err.message);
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
      const queue = getFillableRows(state.rows, {
        filter: state.filter,
        statusFilter: state.statusFilter,
      });
      runFillRows(queue.slice(0, 1));
    });
    els.btnFillAll.addEventListener('click', () => {
      const queue = getFillableRows(state.rows, {
        filter: state.filter,
        statusFilter: state.statusFilter,
      });
      runFillRows(queue);
    });

    const requestStop = () => {
      if (!state.running || abortRequested) return;
      abortRequested = true;
      state.stopRequested = true;
      // A pre-OK bridge wait must not keep Stop pending for its full 1500 ms reply timeout.
      // Post-OK confirmation deliberately runs to completion, so its waits are left alone.
      if (stopChecksEnabled) cancelBridgeWaits();
      addLog('Stop requested; aborting after the current ADF step.');
      render();
    };
    els.btnStopMyhr.addEventListener('click', requestStop);
    els.btnStopImport.addEventListener('click', requestStop);

    els.btnReset.addEventListener('click', () => {
      // Unconfirmed rows stay as they are: they may already be in MyHR, so Reset must not turn
      // them back into ordinary Pending work.
      resetRowsForRetry(state.rows);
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
      cancelBridgeWaits();
    },
    clearStop() {
      abortRequested = false;
      stopChecksEnabled = true;
    },
    isStopRequested() {
      return abortRequested;
    },
    stopChecksEnabled() {
      return stopChecksEnabled;
    },
    beginMyhrOperation,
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
      escHtml,
      isoToMyhrDate,
      myhrDateToIso,
      weekdayFromDate,
      formatHours,
      allowanceOptionLabel,
      classifyRowKind,
      reportToRows,
      matchPlanOption,
      matchContributionOption,
      optionPercentages,
      // row filtering and counting
      importRowStatusBucket,
      matchesImportFiltersFor,
      getFillableRows,
      withoutUnconfirmedRows,
      resetRowsForRetry,
      contributionKey,
      mergeUnconfirmedRows,
      reconcileRow,
      countImportStatuses,
      sumHoursByKind,
      // import payload validation
      parseImportDate,
      validateImportPayload,
      // native click safety
      assertSafeNativeTarget,
      // DOM readers and actions
      readNativeMyhrRows,
      getNativeRowKeysStrict,
      findDialogCancelButton,
      deleteNativeRow,
      closeDeleteConfirmation,
      inspectNativeRowDetails,
      fillSingleRowInMyHr,
      closeOpenAdfDialogs,
      // async / abort plumbing
      abortableSleep: sleep,
      waitForAdfSync,
      cancelBridgeWaits,
      isStopAbort,
      isUnconfirmedError,
      classifyFillFailure,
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
