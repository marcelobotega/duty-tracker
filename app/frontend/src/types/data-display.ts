/**
 * The column anatomy of `AppDataDisplay` (#604), from `docs/design/data-display.md`: every column
 * carries a key, a label and an alignment, a figure column is right-aligned in the system mono, tabular
 * figures, and a width is a fixed content width on the 4 px grid — never a percentage, because a
 * figure column does not grow because the window did.
 */
export interface DataDisplayColumn {
  key: string
  label: string
  width?: number
  align: 'start' | 'end'
  figure?: boolean
  /** A header a screen can sort by: it renders a button and an indicator, never a select above the table. */
  sortable?: boolean
}

/**
 * The order a sortable display is drawn in. The display never decides it: the screen owns the sort
 * and the operation applies it, so a click on the header is a request the screen answers.
 */
export interface DataDisplaySort {
  key: string
  direction: 'ascending' | 'descending'
}

/** The display's one footer line: the label word and the amount it closes with. */
export interface DataDisplayTotal {
  label: string
  amount: string
}

/** How a row is keyed: the name of the property that identifies it under the row's own type. */
export type DataDisplayRowKey<Row extends object> = keyof Row & string
