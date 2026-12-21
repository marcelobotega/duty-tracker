import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const EXT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

globalThis.__DT_MYHR_TEST_MODE__ = true;
const content = require(resolve(EXT_DIR, 'content.js'));

const {
  escHtml,
  getFillableRows,
  importRowStatusBucket,
  resetRowsForRetry,
  withoutUnconfirmedRows,
  validateImportPayload,
  parseImportDate,
  assertSafeNativeTarget,
  contributionKey,
  mergeUnconfirmedRows,
  reconcileRow,
  PLAN_STANDBY,
  PLAN_OVERTIME,
} = content;

function fakeTarget({ text = '', value = '', title = null, ariaLabel = null } = {}) {
  return {
    textContent: text,
    value,
    getAttribute(name) {
      if (name === 'title') return title;
      if (name === 'aria-label') return ariaLabel;
      return null;
    },
  };
}

function standby(date, hours, rateType = 'WEEKDAY_SATURDAY') {
  return { date, dayLabel: 'Monday', hours, rateType, capped: false };
}

// ---------------------------------------------------------------------------
// escHtml: every dynamic value that reaches innerHTML goes through it
// ---------------------------------------------------------------------------

test('escHtml escapes &, <, >, " and \'', () => {
  assert.equal(escHtml(`& < > " '`), '&amp; &lt; &gt; &quot; &#39;');
});

test('escHtml keeps an XSS payload literal instead of creating an element', () => {
  const payload = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
  const escaped = escHtml(payload);

  assert.equal(escaped.includes('<'), false, 'escaped output must not contain a raw <');
  assert.equal(escaped.includes('>'), false, 'escaped output must not contain a raw >');
  assert.equal(escaped.includes('alert(1)'), true, 'the text stays visible, just inert');
  assert.match(escaped, /^&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
});

test('escHtml renders null and undefined as empty text', () => {
  assert.equal(escHtml(null), '');
  assert.equal(escHtml(undefined), '');
});

test('escHtml escapes the ampersand first so entities are not double-decoded', () => {
  assert.equal(escHtml('&lt;script&gt;'), '&amp;lt;script&amp;gt;');
});

// ---------------------------------------------------------------------------
// getFillableRows: one answer for the buttons and for Test 1 / Fill selected
// ---------------------------------------------------------------------------

function filterFixture() {
  return [
    { id: 'standby-1', kind: 'standby', selected: true, status: 'pending', hours: '7.00' },
    { id: 'overtime-1', kind: 'overtime', selected: true, status: 'pending', hours: '4.00' },
    { id: 'overtime-2', kind: 'overtime', selected: false, status: 'pending', hours: '2.00' },
    { id: 'allowance-1', kind: 'allowance', selected: true, status: 'pending', hours: '4.00' },
    { id: 'overtime-3', kind: 'overtime', selected: true, status: 'added', hours: '1.00' },
    { id: 'overtime-4', kind: 'overtime', selected: true, status: 'error', hours: '1.00' },
  ];
}

test('getFillableRows with the Overtime filter skips a hidden, still-checked Standby row', () => {
  const rows = filterFixture();
  const fillable = getFillableRows(rows, { filter: 'overtime' });

  assert.deepEqual(
    fillable.map((row) => row.id),
    ['overtime-1', 'allowance-1', 'overtime-4']
  );
  assert.equal(
    fillable.some((row) => row.kind === 'standby'),
    false,
    'a Standby row hidden by the filter must never be filled'
  );
});

test('getFillableRows respects the status filter', () => {
  const rows = filterFixture();

  assert.deepEqual(
    getFillableRows(rows, { filter: 'all', statusFilter: 'error' }).map((row) => row.id),
    ['overtime-4']
  );
  assert.deepEqual(
    getFillableRows(rows, { filter: 'all', statusFilter: 'done' }).map((row) => row.id),
    []
  );
});

test('getFillableRows skips unselected, added and filling rows', () => {
  const rows = filterFixture();
  rows.push({ id: 'overtime-5', kind: 'overtime', selected: true, status: 'filling', hours: '1.00' });

  const ids = getFillableRows(rows, { filter: 'all' }).map((row) => row.id);

  assert.equal(ids.includes('overtime-2'), false, 'unselected row');
  assert.equal(ids.includes('overtime-3'), false, 'already added row');
  assert.equal(ids.includes('overtime-5'), false, 'filling row');
  assert.equal(ids.includes('standby-1'), true);
});

test('getFillableRows tolerates a null or empty row list', () => {
  assert.deepEqual(getFillableRows(null), []);
  assert.deepEqual(getFillableRows([]), []);
  assert.deepEqual(getFillableRows(undefined, { filter: 'standby' }), []);
});

// ---------------------------------------------------------------------------
// Strict import payload validation
// ---------------------------------------------------------------------------

test('validateImportPayload rejects a payload that is not an object or an array', () => {
  for (const bad of [null, undefined, 'text', 42, true]) {
    assert.throws(() => validateImportPayload(bad), /Invalid import payload: expected an object/);
  }
});

test('validateImportPayload rejects {} with no standbyLines or overtimeLines', () => {
  assert.throws(
    () => validateImportPayload({}),
    /Invalid import payload: the object has no standbyLines or overtimeLines array/
  );
});

test('validateImportPayload rejects an empty array', () => {
  assert.throws(() => validateImportPayload([]), /the array contains no rows/);
});

test('validateImportPayload rejects a null item in an array payload', () => {
  assert.throws(() => validateImportPayload([null]), /row 1 must be an object, got null/);
});

test('validateImportPayload rejects an impossible calendar date', () => {
  assert.throws(
    () => validateImportPayload([{ date: '2026-02-30', hours: 8 }]),
    /row 1 has an invalid date "2026-02-30"/
  );
  assert.throws(
    () =>
      validateImportPayload({
        standbyLines: [standby('2026-13-01', 7)],
        overtimeLines: [],
      }),
    /standbyLines\[0\] has an invalid date/
  );
});

test('validateImportPayload rejects zero, negative and non-numeric hours', () => {
  for (const hours of [0, -1, 'abc', null, Infinity]) {
    assert.throws(
      () => validateImportPayload([{ date: '2026-12-07', hours }]),
      /invalid hours/
    );
  }
});

test('validateImportPayload rejects an unknown standby rateType', () => {
  assert.throws(
    () =>
      validateImportPayload({
        standbyLines: [standby('2026-12-07', 7, 'SUNDAY')],
        overtimeLines: [],
      }),
    /standbyLines\[0\] has unknown rateType "SUNDAY" \(expected WEEKDAY_SATURDAY or SUNDAY_HOLIDAY\)/
  );
});

test('validateImportPayload rejects an unsupported plan in an array payload', () => {
  assert.throws(
    () =>
      validateImportPayload([
        { plan: 'Some Other Plan', date: '2026-12-07', hours: 7 },
      ]),
    /row 1 has unsupported plan "Some Other Plan"/
  );
});

test('validateImportPayload rejects an allowance line without a percentage', () => {
  assert.throws(
    () =>
      validateImportPayload({
        standbyLines: [],
        overtimeLines: [
          { date: '2026-12-07', hours: 4, isAllowanceEntry: true, allowancePercentage: null },
        ],
      }),
    /overtimeLines\[0\] is an allowance entry without a valid allowancePercentage/
  );
});

test('validateImportPayload names the first invalid row and field', () => {
  assert.throws(
    () =>
      validateImportPayload({
        standbyLines: [standby('2026-12-07', 7)],
        overtimeLines: [
          { date: '2026-12-08', hours: 4, isAllowanceEntry: false, allowancePercentage: null },
          { date: 'nope', hours: 2, isAllowanceEntry: false, allowancePercentage: null },
        ],
      }),
    /overtimeLines\[1\] has an invalid date "nope"/
  );
});

test('validateImportPayload accepts a real report and returns its rows', () => {
  const rows = validateImportPayload({
    periodId: 1,
    periodStart: '2026-12-07T14:00:00',
    periodEnd: '2026-12-12T07:00:00',
    incidentCount: 0,
    incidentIds: [],
    holidays: [],
    standbyLines: [standby('2026-12-07', '7.0000'), standby('2026-12-08', '15.0000')],
    overtimeLines: [],
  });

  assert.equal(rows.length, 2);
  assert.equal(rows[0].kind, 'standby');
  assert.equal(rows[0].myhrDate, '07-12-2026');
  assert.equal(rows[1].date, '2026-12-08');
});

test('validateImportPayload accepts a combined two-period standby payload', () => {
  const rows = validateImportPayload({
    periodId: 1,
    standbyLines: [
      standby('2026-12-07', '7.0000'),
      standby('2026-12-13', '1.0000', 'SUNDAY_HOLIDAY'),
      standby('2026-12-14', '9.0000'),
    ],
    overtimeLines: [],
  });

  assert.equal(rows.length, 3);
  assert.equal(rows[1].rateType, 'SUNDAY_HOLIDAY');
  assert.equal(rows[1].optionLabel, 'Sunday (holiday)');
});

test('validateImportPayload accepts a bare array of custom rows', () => {
  const rows = validateImportPayload([
    { date: '07-12-2026', hours: '7.5' },
    { plan: PLAN_OVERTIME, date: '2026-12-08', hours: 4 },
  ]);

  assert.equal(rows.length, 2);
  assert.equal(rows[0].plan, PLAN_STANDBY);
  assert.equal(rows[0].myhrDate, '07-12-2026');
  assert.equal(rows[1].plan, PLAN_OVERTIME);
});

test('validateImportPayload skips a midnight "0.0000" standby line and imports the rest', () => {
  const rows = validateImportPayload({
    periodId: 1,
    standbyLines: [
      standby('2026-12-06', '0.0000'),
      standby('2026-12-07', '7.0000'),
      standby('2026-12-08', '15.0000'),
    ],
    overtimeLines: [],
  });

  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map((row) => row.date),
    ['2026-12-07', '2026-12-08']
  );
  assert.equal(
    rows.some((row) => row.hours === '0.00'),
    false,
    'a zero-hour handover day must not become a MyHR row'
  );
});

test('validateImportPayload rejects a payload whose standby lines are all zero hours', () => {
  assert.throws(
    () =>
      validateImportPayload({
        standbyLines: [standby('2026-12-06', '0.0000')],
        overtimeLines: [],
      }),
    /Invalid import payload: the payload has no rows with hours above zero/
  );
});

test('validateImportPayload rejects a boolean hours field instead of coercing it', () => {
  assert.throws(
    () => validateImportPayload([{ date: '2026-12-07', hours: true }]),
    /row 1 has invalid hours "true"/
  );
  assert.throws(
    () =>
      validateImportPayload({
        standbyLines: [standby('2026-12-07', false)],
        overtimeLines: [],
      }),
    /standbyLines\[0\] has invalid hours "false"/
  );
});

test('validateImportPayload rejects positive hours that format to 0.00 in MyHR', () => {
  assert.throws(
    () =>
      validateImportPayload({
        standbyLines: [standby('2026-12-07', '0.004')],
        overtimeLines: [],
      }),
    /standbyLines\[0\] has hours "0.004" that format to 0\.00/
  );
  assert.throws(
    () =>
      validateImportPayload({
        overtimeLines: [{ date: '2026-12-07', hours: '0.004' }],
      }),
    /overtimeLines\[0\] has hours "0.004" that format to 0\.00/
  );
});

test('validateImportPayload keeps a myhrDate-only standby line and maps its date', () => {
  const rows = validateImportPayload({
    standbyLines: [{ myhrDate: '07-12-2026', hours: '7.0000', rateType: 'WEEKDAY_SATURDAY' }],
    overtimeLines: [],
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].date, '07-12-2026');
  assert.equal(rows[0].myhrDate, '07-12-2026');
  assert.equal(rows[0].dayLabel, 'Mon');
});

test('validateImportPayload keeps a myhrDate-only overtime line and maps its date', () => {
  const rows = validateImportPayload({
    standbyLines: [],
    overtimeLines: [{ myhrDate: '08-12-2026', hours: '1.0000' }],
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].myhrDate, '08-12-2026');
  assert.equal(rows[0].dayLabel, 'Tue');
});

test('getFillableRows never retries a row left unconfirmed after MyHR OK', () => {
  const rows = [
    { id: 'a', selected: true, kind: 'standby', status: 'unconfirmed' },
    { id: 'b', selected: true, kind: 'standby', status: 'pending' },
  ];

  assert.deepEqual(
    getFillableRows(rows, {}).map((row) => row.id),
    ['b'],
    'an unconfirmed row may already exist in MyHR and must not be filled again'
  );
  assert.equal(importRowStatusBucket(rows[0]), 'error', 'the Error pill must still surface it');
});

test('withoutUnconfirmedRows drops rows that may already exist in MyHR', () => {
  const rows = [
    { id: 'a', status: 'unconfirmed' },
    { id: 'b', status: 'pending' },
    { id: 'c', status: 'error' },
  ];

  assert.deepEqual(
    withoutUnconfirmedRows(rows).map((row) => row.id),
    ['b', 'c'],
    'only unconfirmed rows are refused; ordinary retries stay available'
  );
});

test('resetRowsForRetry returns rows to Pending but preserves unconfirmed rows', () => {
  const rows = [
    { id: 'a', status: 'error', error: 'boom' },
    { id: 'b', status: 'unconfirmed', error: 'Check MyHR first' },
    { id: 'c', status: 'added', error: null },
  ];

  resetRowsForRetry(rows);

  assert.equal(rows[0].status, 'pending');
  assert.equal(rows[0].error, null);
  assert.equal(rows[1].status, 'unconfirmed', 'Reset must not turn an unconfirmed row back into work');
  assert.equal(rows[1].error, 'Check MyHR first');
  assert.equal(rows[2].status, 'pending');
});

function importedRow(overrides = {}) {
  return {
    id: 'overtime-0-2026-01-07',
    kind: 'overtime',
    plan: PLAN_OVERTIME,
    optionLabel: 'Overtime hours',
    date: '2026-01-07',
    myhrDate: '07-01-2026',
    hours: '2.00',
    selected: true,
    status: 'pending',
    error: null,
    ...overrides,
  };
}

test('contributionKey treats ISO and MyHR dates of the same contribution as equal', () => {
  assert.equal(
    contributionKey(importedRow()),
    contributionKey(importedRow({ date: '07-01-2026', myhrDate: '07-01-2026' }))
  );
  assert.notEqual(contributionKey(importedRow()), contributionKey(importedRow({ hours: '4.00' })));
  assert.notEqual(
    contributionKey(importedRow()),
    contributionKey(importedRow({ myhrDate: '08-01-2026' }))
  );
});

test('mergeUnconfirmedRows keeps an unconfirmed contribution unconfirmed across a re-import', () => {
  const previous = [importedRow({ status: 'unconfirmed', error: 'MyHR did not confirm a new row' })];
  const merged = mergeUnconfirmedRows(previous, [importedRow()]);

  assert.equal(merged[0].status, 'unconfirmed', 'a re-import must not make the contribution fillable again');
  assert.equal(merged[0].error, 'MyHR did not confirm a new row');
  assert.deepEqual(
    getFillableRows(merged, {}),
    [],
    'Fill and per-row Add must still refuse the matching contribution'
  );
});

test('mergeUnconfirmedRows loads unrelated contributions normally', () => {
  const previous = [importedRow({ status: 'unconfirmed', error: 'Check MyHR first' })];
  const merged = mergeUnconfirmedRows(previous, [
    importedRow({ id: 'standby-0-2026-01-05', kind: 'standby', plan: PLAN_STANDBY, optionLabel: 'Monday - Saturday', myhrDate: '05-01-2026', hours: '24.00' }),
    importedRow({ id: 'overtime-1-2026-01-08', myhrDate: '08-01-2026', hours: '1.50' }),
  ]);

  assert.deepEqual(
    merged.map((row) => row.status),
    ['pending', 'pending'],
    'only the interrupted contribution is held back'
  );
  assert.equal(merged.length, 2, 'the import, not the old queue, decides which rows exist');
});

test('mergeUnconfirmedRows leaves the import untouched when nothing was unconfirmed', () => {
  const previous = [importedRow({ status: 'error', error: 'boom' })];
  const merged = mergeUnconfirmedRows(previous, [importedRow()]);
  assert.equal(merged[0].status, 'pending');
  assert.equal(merged[0].error, null);
});

test('mergeUnconfirmedRows tolerates missing queues', () => {
  assert.deepEqual(mergeUnconfirmedRows(null, []), []);
  assert.deepEqual(mergeUnconfirmedRows([], null), []);
});

test('reconcileRow records the answer the user found in MyHR', () => {
  const missing = importedRow({ status: 'unconfirmed', error: 'Check MyHR first' });
  reconcileRow(missing, 'pending');
  assert.equal(missing.status, 'pending');
  assert.equal(missing.error, null);
  assert.deepEqual(
    getFillableRows([missing], {}).map((entry) => entry.id),
    [missing.id],
    'a contribution the user did not find in MyHR is ordinary work again'
  );

  const present = importedRow({ status: 'unconfirmed', error: 'Check MyHR first' });
  reconcileRow(present, 'added');
  assert.equal(present.status, 'added', 'a contribution already in MyHR must never be staged again');
  assert.equal(present.error, null);
  assert.deepEqual(
    getFillableRows([present], {}),
    [],
    'answering "In MyHR" must keep the row out of Fill and per-row Add'
  );
});

test('reconcileRow refuses an outcome it cannot prove', () => {
  const row = importedRow({ status: 'unconfirmed', error: 'Check MyHR first' });

  assert.throws(() => reconcileRow(row, 'checked'), /Unknown reconcile outcome: checked/);
  assert.throws(() => reconcileRow(row), /Unknown reconcile outcome: undefined/);
  assert.equal(row.status, 'unconfirmed', 'a refused outcome leaves the warning where it was');
  assert.equal(row.error, 'Check MyHR first');
});

test('validateImportPayload rejects a non-boolean isAllowanceEntry', () => {
  assert.throws(
    () =>
      validateImportPayload({
        standbyLines: [],
        overtimeLines: [
          {
            date: '2026-12-07',
            hours: 4,
            isAllowanceEntry: 'false',
            allowancePercentage: null,
          },
        ],
      }),
    /overtimeLines\[0\] has invalid isAllowanceEntry "false" \(expected a boolean\)/
  );
});

test('parseImportDate accepts real dates and rejects impossible ones', () => {
  assert.equal(parseImportDate('2026-12-07'), '2026-12-07');
  assert.equal(parseImportDate('07-12-2026'), '2026-12-07');
  assert.equal(parseImportDate('2026-02-29'), '');
  assert.equal(parseImportDate('2024-02-29'), '2024-02-29');
  assert.equal(parseImportDate('2026-00-10'), '');
  assert.equal(parseImportDate(''), '');
});

// ---------------------------------------------------------------------------
// assertSafeNativeTarget: Save, Continue and Submit are never clicked
// ---------------------------------------------------------------------------

test('assertSafeNativeTarget rejects Save, Continue and Submit targets', () => {
  assert.throws(() => assertSafeNativeTarget(fakeTarget({ text: 'Save' })), /Refusing to click "Save"/);
  assert.throws(
    () => assertSafeNativeTarget(fakeTarget({ text: 'Save and Close' })),
    /Refusing to click "Save"/
  );
  assert.throws(
    () => assertSafeNativeTarget(fakeTarget({ text: 'Continue' })),
    /Refusing to click "Continue"/
  );
  assert.throws(
    () => assertSafeNativeTarget(fakeTarget({ value: 'Submit' })),
    /Refusing to click "Submit"/
  );
});

test('assertSafeNativeTarget rejects a target only labelled through title or aria-label', () => {
  assert.throws(
    () => assertSafeNativeTarget(fakeTarget({ text: 'OK', title: 'Save and continue' })),
    /Refusing to click/
  );
  assert.throws(
    () => assertSafeNativeTarget(fakeTarget({ text: 'OK', ariaLabel: 'Submit entry' })),
    /Refusing to click/
  );
});

test('assertSafeNativeTarget allows OK, Add, Delete, Cancel, Close and Edit', () => {
  for (const label of ['OK', 'Add', 'Delete', 'Cancel', 'Close', 'Edit', 'Manage Contributions']) {
    assert.doesNotThrow(() => assertSafeNativeTarget(fakeTarget({ text: label })), label);
  }
});

test('assertSafeNativeTarget rejects any label starting with Save, Continue or Submit', () => {
  for (const label of ['Save and Close', 'Continue later', 'Submit entry', 'Submit']) {
    assert.throws(
      () => assertSafeNativeTarget(fakeTarget({ text: label })),
      /Refusing to click/,
      `${label} leads with a committing control`
    );
  }
});

test('assertSafeNativeTarget rejects labels with trailing punctuation', () => {
  for (const label of ['Continue…', 'Save!', 'Submit.']) {
    assert.throws(
      () => assertSafeNativeTarget(fakeTarget({ text: label })),
      /Refusing to click/,
      `${label} is a committing control even with punctuation`
    );
  }
});

test('assertSafeNativeTarget does not match words that merely contain save or submit', () => {
  for (const label of ['Saved entries', 'Submission history', 'OK']) {
    assert.doesNotThrow(
      () => assertSafeNativeTarget(fakeTarget({ text: label })),
      `${label} should not be treated as a committing control`
    );
  }
});

test('assertSafeNativeTarget refuses a missing target', () => {
  assert.throws(() => assertSafeNativeTarget(null), /native target is missing/);
});
