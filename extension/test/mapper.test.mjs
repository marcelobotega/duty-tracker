import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const EXT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Importing content.js must not boot the panel: the file skips browser startup
// when this flag is set.
globalThis.__DT_MYHR_TEST_MODE__ = true;
const content = require(resolve(EXT_DIR, 'content.js'));

const {
  PLAN_STANDBY,
  PLAN_OVERTIME,
  isoToMyhrDate,
  myhrDateToIso,
  weekdayFromDate,
  formatHours,
  allowanceOptionLabel,
  classifyRowKind,
  reportToRows,
  matchContributionOption,
  optionPercentages,
  importRowStatusBucket,
  matchesImportFiltersFor,
  countImportStatuses,
  sumHoursByKind,
} = content;

test('importing content.js in Node does not boot the panel', () => {
  assert.equal(typeof globalThis.document, 'undefined');
  assert.equal(typeof globalThis.chrome, 'undefined');
  assert.equal(content.isBrowserRuntime(), false);
  assert.equal(typeof content.deleteNativeRow, 'function');
  assert.equal(typeof content.inspectNativeRowDetails, 'function');
  assert.equal(typeof content.abortableSleep, 'function');
});

test('isoToMyhrDate converts ISO to DD-MM-YYYY', () => {
  assert.equal(isoToMyhrDate('2026-01-05'), '05-01-2026');
  assert.equal(isoToMyhrDate('2026-12-31'), '31-12-2026');
  assert.equal(isoToMyhrDate(' 2026-01-05 '), '05-01-2026');
  assert.equal(isoToMyhrDate('2026-01-05T22:30:00'), '05-01-2026');
});

test('isoToMyhrDate passes DD-MM-YYYY through unchanged', () => {
  assert.equal(isoToMyhrDate('05-01-2026'), '05-01-2026');
  assert.equal(isoToMyhrDate('31-12-2026'), '31-12-2026');
});

test('isoToMyhrDate tolerates empty and nullish input', () => {
  assert.equal(isoToMyhrDate(''), '');
  assert.equal(isoToMyhrDate(null), '');
  assert.equal(isoToMyhrDate(undefined), '');
});

test('myhrDateToIso round-trips DD-MM-YYYY', () => {
  assert.equal(myhrDateToIso('05-01-2026'), '2026-01-05');
  assert.equal(myhrDateToIso('2026-01-05'), '2026-01-05');
  assert.equal(myhrDateToIso('not a date'), '');
});

test('weekdayFromDate resolves the short weekday label', () => {
  assert.equal(weekdayFromDate('2026-01-05'), 'Mon');
  assert.equal(weekdayFromDate('05-01-2026'), 'Mon');
  assert.equal(weekdayFromDate('2026-01-10'), 'Sat');
  assert.equal(weekdayFromDate(''), '');
});

test('formatHours renders two decimals', () => {
  assert.equal(formatHours(24), '24.00');
  assert.equal(formatHours('2.5'), '2.50');
  assert.equal(formatHours(0), '0.00');
  assert.equal(formatHours('8'), '8.00');
  assert.equal(formatHours(1.005), '1.00');
});

test('formatHours falls back to a string for non-numeric input', () => {
  assert.equal(formatHours('abc'), 'abc');
  assert.equal(formatHours(null), '0.00');
  assert.equal(formatHours(undefined), '0.00');
});

test('allowanceOptionLabel maps 100% to Extra Hours', () => {
  assert.equal(allowanceOptionLabel(100), 'Extra Hours 100%');
  assert.equal(allowanceOptionLabel('100'), 'Extra Hours 100%');
});

test('allowanceOptionLabel maps other percentages to Hours overtime all', () => {
  assert.equal(allowanceOptionLabel(35), 'Hours overtime all 35%');
  assert.equal(allowanceOptionLabel(50), 'Hours overtime all 50%');
  assert.equal(allowanceOptionLabel('50'), 'Hours overtime all 50%');
});

test('classifyRowKind distinguishes standby, overtime and allowance', () => {
  assert.equal(classifyRowKind(PLAN_STANDBY, 'Monday - Saturday'), 'standby');
  assert.equal(classifyRowKind('NL Allowances - Standby allowance', ''), 'standby');
  assert.equal(classifyRowKind(PLAN_OVERTIME, 'Overtime hours'), 'overtime');
  assert.equal(classifyRowKind(PLAN_OVERTIME, 'Hours overtime all 50%'), 'allowance');
  assert.equal(classifyRowKind(PLAN_OVERTIME, 'Extra Hours 100%'), 'allowance');
  assert.equal(classifyRowKind('Some other plan', 'whatever'), 'other');
});

const FULL_REPORT = {
  periodId: 7,
  periodStart: '2026-01-05T00:00:00',
  periodEnd: '2026-01-12T00:00:00',
  incidentCount: 3,
  incidentIds: [1, 2, 3],
  holidays: [{ date: '2026-01-06', name: 'Epiphany' }],
  standbyLines: [
    { date: '2026-01-05', dayLabel: 'Monday', hours: 24, rateType: 'WEEKDAY_SATURDAY', capped: false },
    { date: '2026-01-06', dayLabel: 'Tuesday', hours: 24, rateType: 'SUNDAY_HOLIDAY', capped: true },
  ],
  overtimeLines: [
    { date: '2026-01-07', isAllowanceEntry: false, allowancePercentage: null, hours: 2.5, incidentIds: [1] },
    { date: '2026-01-08', isAllowanceEntry: true, allowancePercentage: 50, hours: 3, incidentIds: [2] },
    { date: '2026-01-09', isAllowanceEntry: true, allowancePercentage: 100, hours: 1.25, incidentIds: [3] },
  ],
};

test('reportToRows maps a full OnCallPeriodReportResponse', () => {
  const rows = reportToRows(FULL_REPORT);
  assert.equal(rows.length, 5);

  const [firstStandby, secondStandby, overtime, allowance50, allowance100] = rows;

  assert.equal(firstStandby.id, 'standby-0-2026-01-05');
  assert.equal(firstStandby.kind, 'standby');
  assert.equal(firstStandby.plan, PLAN_STANDBY);
  assert.equal(firstStandby.date, '2026-01-05');
  assert.equal(firstStandby.myhrDate, '05-01-2026');
  assert.equal(firstStandby.dayLabel, 'Mon');
  assert.equal(firstStandby.optionLabel, 'Monday - Saturday');
  assert.equal(firstStandby.hours, '24.00');
  assert.equal(firstStandby.rateType, 'WEEKDAY_SATURDAY');
  assert.equal(firstStandby.capped, false);
  assert.equal(firstStandby.selected, true);
  assert.equal(firstStandby.status, 'pending');
  assert.equal(firstStandby.error, null);

  assert.equal(secondStandby.optionLabel, 'Sunday (holiday)');
  assert.equal(secondStandby.rateType, 'SUNDAY_HOLIDAY');
  assert.equal(secondStandby.capped, true);

  assert.equal(overtime.kind, 'overtime');
  assert.equal(overtime.plan, PLAN_OVERTIME);
  assert.equal(overtime.optionLabel, 'Overtime hours');
  assert.equal(overtime.hours, '2.50');
  assert.equal(overtime.isAllowanceEntry, false);
  assert.equal(overtime.allowancePercentage, null);

  assert.equal(allowance50.kind, 'allowance');
  assert.equal(allowance50.isAllowanceEntry, true);
  assert.equal(allowance50.allowancePercentage, 50);
  assert.equal(allowance50.optionLabel, 'Hours overtime all 50%');
  assert.equal(allowance50.hours, '3.00');

  assert.equal(allowance100.kind, 'allowance');
  assert.equal(allowance100.optionLabel, 'Extra Hours 100%');
  assert.equal(allowance100.hours, '1.25');
});

test('reportToRows accepts the Electron OnCallPeriodReport string-decimal shape', () => {
  // The app's `clipboard:writeText` carries the operation's own answer, so every decimal is the
  // stored text at its scale and the extra top-level keys ride along. The panel reads the two
  // line arrays and must not care about the rest.
  const rows = reportToRows({
    periodId: 9,
    periodStart: '2026-01-05T14:00:00',
    periodEnd: '2026-01-12T14:00:00',
    incidentCount: 2,
    incidentIds: [4, 5],
    holidays: [{ date: '2026-01-06', name: 'Epiphany' }],
    standbyLines: [
      { date: '2026-01-05', dayLabel: 'Monday', hours: '7.0000', rateType: 'WEEKDAY_SATURDAY', capped: false },
      { date: '2026-01-06', dayLabel: 'Holiday', hours: '24.0000', rateType: 'SUNDAY_HOLIDAY', capped: false },
    ],
    overtimeLines: [
      { date: '2026-01-07', isAllowanceEntry: false, allowancePercentage: null, hours: '2.0000', incidentIds: [4] },
      { date: '2026-01-07', isAllowanceEntry: true, allowancePercentage: '50.0000', hours: '2.0000', incidentIds: [4] },
    ],
    createdAt: '2026-01-05T14:00',
    unpriced: { ignored: true },
  });

  assert.equal(rows.length, 4);

  const [weekday, holiday, base, allowance] = rows;

  assert.equal(weekday.optionLabel, 'Monday - Saturday');
  assert.equal(weekday.rateType, 'WEEKDAY_SATURDAY');
  assert.equal(weekday.dayLabel, 'Mon');
  assert.equal(weekday.hours, '7.00');
  assert.equal(weekday.capped, false);

  // A holiday's day label is the app's word, not a weekday; the option follows the rate type.
  assert.equal(holiday.dayLabel, 'Hol');
  assert.equal(holiday.rateType, 'SUNDAY_HOLIDAY');
  assert.equal(holiday.optionLabel, 'Sunday (holiday)');
  assert.equal(holiday.hours, '24.00');

  assert.equal(base.kind, 'overtime');
  assert.equal(base.hours, '2.00');
  assert.equal(base.allowancePercentage, null);

  assert.equal(allowance.kind, 'allowance');
  assert.equal(allowance.allowancePercentage, 50);
  assert.equal(allowance.optionLabel, 'Hours overtime all 50%');
  assert.equal(allowance.hours, '2.00');
});

test('reportToRows maps every rate type but SUNDAY_HOLIDAY to Monday - Saturday', () => {
  const rows = reportToRows({
    standbyLines: [
      { date: '2026-01-05', hours: 24, rateType: 'WEEKDAY_SATURDAY' },
      { date: '2026-01-06', hours: 24, rateType: 'SATURDAY' },
      { date: '2026-01-07', hours: 24, rateType: null },
      { date: '2026-01-08', hours: 24, rateType: 'SUNDAY_HOLIDAY' },
    ],
    overtimeLines: [],
  });

  assert.deepEqual(
    rows.map((row) => row.optionLabel),
    ['Monday - Saturday', 'Monday - Saturday', 'Monday - Saturday', 'Sunday (holiday)']
  );
});

test('reportToRows ignores extra top-level report keys', () => {
  const rows = reportToRows(FULL_REPORT);
  const bare = reportToRows({
    standbyLines: FULL_REPORT.standbyLines,
    overtimeLines: FULL_REPORT.overtimeLines,
  });
  assert.deepEqual(rows, bare);
});

test('reportToRows accepts a bare array of custom rows', () => {
  const rows = reportToRows([
    { date: '2026-01-05', plan: PLAN_STANDBY, option: 'Monday - Saturday', hours: 24 },
    { date: '2026-01-06', plan: PLAN_OVERTIME, option: 'Overtime hours', hours: '1.5' },
  ]);

  assert.equal(rows.length, 2);
  assert.equal(rows[0].id, 'custom-0');
  assert.equal(rows[0].kind, 'standby');
  assert.equal(rows[0].myhrDate, '05-01-2026');
  assert.equal(rows[0].dayLabel, 'Mon');
  assert.equal(rows[0].hours, '24.00');

  assert.equal(rows[1].id, 'custom-1');
  assert.equal(rows[1].kind, 'overtime');
  assert.equal(rows[1].hours, '1.50');
});

test('reportToRows defaults a bare array row without plan to standby', () => {
  const [row] = reportToRows([{ date: '2026-01-05', hours: 12 }]);
  assert.equal(row.plan, PLAN_STANDBY);
  assert.equal(row.kind, 'standby');
  assert.equal(row.optionLabel, '');
});

test('reportToRows keeps a bare-array myhrDate for date, myhrDate and dayLabel', () => {
  const [row] = reportToRows([{ myhrDate: '07-12-2026', hours: 1 }]);
  assert.equal(row.date, '07-12-2026');
  assert.equal(row.myhrDate, '07-12-2026');
  assert.equal(row.dayLabel, 'Mon');
});

test('reportToRows accepts already DD-MM-YYYY dates', () => {
  const rows = reportToRows({
    standbyLines: [{ date: '05-01-2026', hours: 24, rateType: 'WEEKDAY_SATURDAY' }],
    overtimeLines: [],
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].date, '05-01-2026');
  assert.equal(rows[0].myhrDate, '05-01-2026');
  assert.equal(rows[0].dayLabel, 'Mon');
});

test('reportToRows handles empty and nullish input', () => {
  assert.deepEqual(reportToRows({}), []);
  assert.deepEqual(reportToRows({ standbyLines: [], overtimeLines: [] }), []);
  assert.deepEqual(reportToRows([]), []);
  assert.deepEqual(reportToRows(null), []);
  assert.deepEqual(reportToRows({ standbyLines: 'nope', overtimeLines: 42 }), []);
});

test('reportToRows gives every row a unique id', () => {
  const rows = reportToRows(FULL_REPORT);
  const ids = rows.map((row) => row.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('importRowStatusBucket buckets pending, filling, added and error', () => {
  assert.equal(importRowStatusBucket({ status: 'pending' }), 'pending');
  assert.equal(importRowStatusBucket({ status: 'filling' }), 'pending');
  assert.equal(importRowStatusBucket({ status: 'added' }), 'done');
  assert.equal(importRowStatusBucket({ status: 'error' }), 'error');
});

test('matchesImportFiltersFor filters by kind', () => {
  const standby = { kind: 'standby', status: 'pending' };
  const overtime = { kind: 'overtime', status: 'pending' };
  const allowance = { kind: 'allowance', status: 'pending' };

  assert.equal(matchesImportFiltersFor(standby, 'all', null), true);
  assert.equal(matchesImportFiltersFor(standby, 'standby', null), true);
  assert.equal(matchesImportFiltersFor(overtime, 'standby', null), false);
  assert.equal(matchesImportFiltersFor(overtime, 'overtime', null), true);
  assert.equal(matchesImportFiltersFor(allowance, 'overtime', null), true);
  assert.equal(matchesImportFiltersFor(standby, 'overtime', null), false);
});

test('matchesImportFiltersFor filters by status bucket', () => {
  const added = { kind: 'standby', status: 'added' };
  const failed = { kind: 'standby', status: 'error' };
  const pending = { kind: 'standby', status: 'filling' };

  assert.equal(matchesImportFiltersFor(added, 'all', 'done'), true);
  assert.equal(matchesImportFiltersFor(pending, 'all', 'done'), false);
  assert.equal(matchesImportFiltersFor(failed, 'all', 'error'), true);
  assert.equal(matchesImportFiltersFor(pending, 'all', 'pending'), true);
  assert.equal(matchesImportFiltersFor(added, 'standby', 'done'), true);
  assert.equal(matchesImportFiltersFor(added, 'overtime', 'done'), false);
});

test('countImportStatuses counts each bucket', () => {
  const counts = countImportStatuses([
    { status: 'pending' },
    { status: 'filling' },
    { status: 'added' },
    { status: 'error' },
  ]);
  assert.deepEqual(counts, { pending: 2, done: 1, error: 1 });

  assert.deepEqual(countImportStatuses([]), { pending: 0, done: 0, error: 0 });
  assert.deepEqual(countImportStatuses(null), { pending: 0, done: 0, error: 0 });
});

test('sumHoursByKind totals hours per kind and ignores unknown kinds', () => {
  const totals = sumHoursByKind([
    { kind: 'standby', hours: '24.00' },
    { kind: 'standby', hours: 12 },
    { kind: 'overtime', hours: '2.5' },
    { kind: 'allowance', hours: '1.25' },
    { kind: 'other', hours: 99 },
    { kind: 'overtime' },
  ]);
  assert.deepEqual(totals, { standby: 36, overtime: 2.5, allowance: 1.25 });
});

test('sumHoursByKind handles empty input', () => {
  assert.deepEqual(sumHoursByKind([]), { standby: 0, overtime: 0, allowance: 0 });
  assert.deepEqual(sumHoursByKind(null), { standby: 0, overtime: 0, allowance: 0 });
});

// ---------------------------------------------------------------------------
// matchContributionOption: the Option field must be the row's own option
// ---------------------------------------------------------------------------

const CONTRACTS_OPTIONS = [
  { value: '', text: 'Select an option' },
  { value: '1', text: 'Overtime hours' },
  { value: '2', text: 'Hours overtime all 50%' },
  { value: '3', text: 'Extra Hours 100%' },
  { value: '4', text: 'Hours overtime all 150%' },
];

function optionRow(overrides = {}) {
  return {
    kind: 'overtime',
    rateType: null,
    isAllowanceEntry: false,
    allowancePercentage: null,
    optionLabel: 'Overtime hours',
    ...overrides,
  };
}

test('matchContributionOption selects an explicit option label', () => {
  const matched = matchContributionOption(
    CONTRACTS_OPTIONS,
    optionRow({ optionLabel: 'Extra Hours 100%' })
  );
  assert.equal(matched.text, 'Extra Hours 100%');
});

test('matchContributionOption defaults to base overtime only when the option is omitted', () => {
  const matched = matchContributionOption(CONTRACTS_OPTIONS, optionRow({ optionLabel: '' }));
  assert.equal(matched.text, 'Overtime hours');
});

test('matchContributionOption refuses to substitute base overtime for an unmatched option', () => {
  const onlyBase = [{ value: '1', text: 'Overtime hours' }];
  const matched = matchContributionOption(
    onlyBase,
    // A bare-array custom row: the label is explicit but its percentage makes it an allowance.
    optionRow({ kind: 'allowance', optionLabel: 'Extra Hours 100%' })
  );
  assert.equal(
    matched,
    undefined,
    'an explicit option that MyHR does not offer must fail in selectAdfChoice, not stage base overtime'
  );
});

test('matchContributionOption reports an unmatched explicit base label instead of guessing', () => {
  const options = [
    { value: '1', text: 'Overtime hours' },
    { value: '2', text: 'Hours overtime all 50%' },
  ];
  assert.equal(
    matchContributionOption(options, optionRow({ optionLabel: 'Overtime hours' })).value,
    '1'
  );
  assert.equal(
    matchContributionOption(options, optionRow({ optionLabel: 'Overtime hours (night)' })),
    undefined
  );
});

test('matchContributionOption matches the allowance percentage exactly, never as a substring', () => {
  const matched = matchContributionOption(
    CONTRACTS_OPTIONS,
    optionRow({ kind: 'allowance', isAllowanceEntry: true, allowancePercentage: 50 })
  );
  assert.equal(matched.text, 'Hours overtime all 50%');

  const only150 = [{ value: '4', text: 'Hours overtime all 150%' }];
  assert.equal(
    matchContributionOption(
      only150,
      optionRow({ kind: 'allowance', isAllowanceEntry: true, allowancePercentage: 50 })
    ),
    undefined,
    '50% must not match the 150% option'
  );
});

test('matchContributionOption prefers the allowance label over a bare percentage option', () => {
  const options = [
    { value: '9', text: '50% shift loading' },
    { value: '2', text: 'Hours overtime all 50%' },
  ];
  const matched = matchContributionOption(
    options,
    optionRow({ kind: 'allowance', isAllowanceEntry: true, allowancePercentage: 50 })
  );
  assert.equal(matched.text, 'Hours overtime all 50%');
});

test('optionPercentages reads every percentage as a number', () => {
  assert.deepEqual(optionPercentages('Hours overtime all 50%'), [50]);
  assert.deepEqual(optionPercentages('Hours overtime all 150%'), [150]);
  assert.deepEqual(optionPercentages('extra hours 100 %'), [100]);
  assert.deepEqual(optionPercentages('Hours overtime all 50,5%'), [50.5]);
  assert.deepEqual(optionPercentages('Hours overtime all 50% and 100%'), [50, 100]);
  assert.deepEqual(optionPercentages('Overtime hours'), []);
});

test('matchContributionOption still resolves both standby variants', () => {
  const options = [
    { value: '', text: 'Select an option' },
    { value: '1', text: 'Monday - Saturday' },
    { value: '2', text: 'Sunday (holiday)' },
  ];
  assert.equal(
    matchContributionOption(options, { kind: 'standby', rateType: 'WEEKDAY_SATURDAY' }).text,
    'Monday - Saturday'
  );
  assert.equal(
    matchContributionOption(options, { kind: 'standby', rateType: 'SUNDAY_HOLIDAY' }).text,
    'Sunday (holiday)'
  );
});
