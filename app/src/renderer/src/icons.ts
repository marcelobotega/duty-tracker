import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CalendarClock,
  CalendarOff,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Coins,
  Copy,
  Database,
  Download,
  Ellipsis,
  FileQuestion,
  FileText,
  Folder,
  History,
  Info,
  Pencil,
  PanelLeft,
  Plus,
  Radio,
  RefreshCw,
  Settings,
  Trash2,
  TriangleAlert,
  User,
  X
} from '@lucide/vue'
import type { LucideIcon } from '@lucide/vue'

/**
 * The icon vocabulary of `docs/design/wrappers.md` § The icon vocabulary: one authored map from
 * concept to lucide glyph, and the document is what decides which concepts exist. `AppIcon`'s
 * `name` is a key of this map, so a concept without a glyph fails to compile and a glyph without a
 * concept does not exist.
 *
 * Glyphs arrive by name because the map is the whole bundle: a namespace import would ship the set
 * and no glyph would be a concept. Only this file may reach `@lucide/vue`; ESLint enforces it.
 */
export const ICONS = {
  currentPeriod: Clock,
  periods: CalendarRange,
  /** Browsing what already exists, as the periods ledger does. */
  browse: Folder,
  settings: Settings,
  profile: User,
  database: Database,
  sidebarToggle: PanelLeft,
  create: Plus,
  edit: Pencil,
  delete: Trash2,
  /** Ask the source again: a failed read, the feed, an update check. */
  refresh: RefreshCw,
  /** A staged update, which is not a refresh: the bundle already exists. */
  update: Download,
  periodActive: Radio,
  periodScheduled: CalendarClock,
  periodEnded: History,
  cappedStandbyDay: TriangleAlert,
  holiday: CalendarOff,
  incident: FileText,
  earnings: Coins,
  report: ClipboardList,
  /** Repeating a value into another surface: the report that is pasted into MyHR. */
  copy: Copy,
  information: Info,
  /** An address no screen answers. */
  notFound: FileQuestion,
  /** Disclosure a reader opens in place, as a select does. */
  chevronDown: ChevronDown,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  /** Opening a calendar to pick a day, as a date picker does. */
  calendar: Calendar,
  /** Opening a clock to pick a time, as a time picker does. */
  clock: Clock,
  more: Ellipsis,
  close: X,
  back: ArrowLeft,
  forward: ArrowRight
} as const satisfies Record<string, LucideIcon>

/** A concept in the vocabulary. A name that is not a key does not compile. */
export type IconName = keyof typeof ICONS

/** The four sizes the design draws a glyph at. */
export type IconSize = 16 | 20 | 24 | 32
