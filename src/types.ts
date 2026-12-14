export type Role = 'admin' | 'editor' | 'viewer';

/** A department with its own modules and data (see src/areas.ts). */
export type AreaId = 'assembly' | 'partWarehouse' | 'ncr';
/** What a user may do in one work area. */
export type AreaAccess = 'none' | 'view' | 'edit';

export interface AppUser {
  uid: string;
  name: string;
  email: string;
  /** 'admin' = system admin: settings, users and permissions, full access to every area. */
  role: Role;
  /** Access per work area; a missing entry falls back to the role (see accessOf). */
  areas?: Partial<Record<AreaId, AreaAccess>>;
}

export interface Line {
  id: string;
  code: string;
  order: number;
  setter: string;
  defaultWorkerIds: string[];
  includeInTotal: boolean;
  active: boolean;
}

/** A setter and the order they appear in; lines point to a setter by name (Line.setter). */
export interface Setter {
  id: string;
  name: string;
  order: number;
}

/** Display names for the two monthly targets; admins can rename them. */
export interface TargetLabels { per: string; lot: string }
export const DEFAULT_TARGET_LABELS: TargetLabels = { per: 'เป้า % PER', lot: 'เป้า Lot out' };

export interface Worker {
  id: string;
  name: string;
  active: boolean;
}

/** One line on one day. `date` is YYYY-MM-DD. */
export interface PerEntry {
  date: string;
  lineId: string;
  workerIds: string[];
  per: number;
  /** Note for each worker, same order as workerIds (absent when none was written). */
  notes?: string[];
  /** OT hours for each worker, same order as workerIds (null = no OT; absent when nobody has OT). */
  ot?: (number | null)[];
}

export interface LotEntry {
  date: string;
  sent: number;
  patrol: number;
  fg: number;
  /** Optional detail of each lot out: part number, type, note and photos. */
  items?: LotItem[];
  /** The day's note on Lot out, shown only in the daily Lot out chart's tooltip. */
  note?: string;
}

export type LotKind = 'patrol' | 'fg';
export interface LotItem {
  id: string;
  partNo: string;
  /** Product name, shown with the Part No. */
  product?: string;
  /** U-Line that made the job. */
  lineId?: string;
  kind: LotKind;
  note: string;
  /** Image URLs (uploaded photos). */
  images: string[];
}

/** 'leave' is the old "ลา" without a type, kept so earlier records still read. */
export type AbsenceReason = 'sick' | 'personal' | 'vacation' | 'other' | 'absent' | 'leave';
export const ABSENCE_LABEL: Record<AbsenceReason, string> = {
  sick: 'ลาป่วย', personal: 'ลากิจ', vacation: 'ลาพักร้อน', other: 'อื่นๆ', absent: 'ขาดงาน', leave: 'ลา (ไม่ระบุประเภท)',
};
/** The types offered when entering a new absence, in this order. */
export const ABSENCE_CHOICES: AbsenceReason[] = ['sick', 'personal', 'vacation', 'other', 'absent'];

/** Reads an old "ลา" record by the type written in its note (ลาป่วย, ลากิจ, ลาพักร้อน). */
export function normalizeAbsence(a: Absence): Absence {
  if (a.reason !== 'leave') return a;
  const n = a.note ?? '';
  const reason: AbsenceReason = /ป่วย/.test(n) ? 'sick' : /กิจ/.test(n) ? 'personal' : /พักร้อน/.test(n) ? 'vacation' : 'leave';
  if (reason === 'leave') return a;
  const note = n.replace(/^\s*ลา(ป่วย|กิจ|พักร้อน)\s*[:,-]?\s*/, '').trim();
  return { ...a, reason, note };
}
/** One worker who did not come to work on a day. */
export interface Absence {
  workerId: string;
  reason: AbsenceReason;
  note: string;
}
export interface AbsenceDay { date: string; list: Absence[] }

export type CostCategory = 'electric' | 'laborOT' | 'laborSub' | 'consumed';
export const COST_CATEGORIES: CostCategory[] = ['electric', 'laborOT', 'laborSub', 'consumed'];

/** `month` is YYYY-MM. */
export interface CostMonth {
  month: string;
  standard: Record<CostCategory, number | null>;
  actual: Record<CostCategory, number | null>;
  /** Free-text remark per category, shown next to Variance in reports. */
  note?: Partial<Record<CostCategory, string>>;
}

export interface Target {
  month: string;
  perTarget: number;
  lotOutTarget: number;
}

/** Imported history for months before the system existed. */
export interface MonthlySummary {
  month: string;
  per: number | null;
  lotSent: number | null;
  lotOut: number | null;
  /** Lot out FG count, entered by hand for months imported without a Patrol/FG split. */
  lotFg?: number | null;
}

export type Period =
  | { kind: 'year'; year: number }
  | { kind: 'month'; month: string }
  | { kind: 'range'; from: string; to: string };

/**
 * Monthly production and cost figures entered by hand (YYYY-MM). Per-piece values
 * (Process THB/Pcs., Pcs./head, Expense/Pcs.) are computed, never stored.
 */
export interface OpsMonth {
  month: string;
  /** Assembly production volume: PLAN (PN) and ACTUAL (AS), pieces. */
  prodPlan: number | null;
  prodActual: number | null;
  /** Material cost Standard and Actual, as in the "Material cost Variance" report. */
  matStd: number | null;
  matAct: number | null;
  /** Actual process cost for the month, baht. */
  processCost: number | null;
  /** Head count used for Pcs./head. */
  headcount: number | null;
  /** Total expense for the month, baht (Expense/Pcs.). */
  expense: number | null;
  /** Pieces for Process THB/Pcs. (the "Production" line of the Process cost report); blank = ACTUAL. */
  prodForCost?: number | null;
  /** Pieces for Pcs./head and Expense/Pcs. when it differs from ACTUAL (AS); blank = ACTUAL. */
  prodForHead?: number | null;
  /** A month note per chart topic, shown only in that chart's tooltip (never drawn on it). */
  notes?: Partial<Record<AsmNoteKey, string>>;
}

/**
 * Assembly topics with a month note on the monthly page: %PER and Lot out (their charts come from
 * the daily page), the four production charts and %OTD. Cost keeps its own note per category.
 */
export const ASM_NOTE_KEYS = ['per', 'lot', 'prod', 'mat', 'process', 'head', 'otd'] as const;
export type AsmNoteKey = typeof ASM_NOTE_KEYS[number];

/** One product group's On-Time Delivery for a month: plan and on-time qty per week W1–W4. */
export interface OtdRow {
  group: string;
  weeks: { plan: number; otd: number }[];
  /** Total On Plan: total plan and goods received. */
  onPlan?: { plan: number; gr: number };
  /** Total, Stock Item and Non Stock Item rows are summaries, not product groups. */
  kind: 'group' | 'total' | 'stock' | 'nonstock';
}

/**
 * %OTD FG 81 for one month (YYYY-MM). Either the full table uploaded from the
 * "OTD FG81" sheet, or only the monthly %OTD taken from the workbook's history.
 */
export interface OtdMonth {
  month: string;
  /** Monthly %OTD as a fraction (0.97 = 97%). */
  pct: number | null;
  rows?: OtdRow[];
  /** The sheet's "Update" date (YYYY-MM-DD). */
  updated?: string;
  source: 'upload' | 'history';
  /** Name of the uploaded workbook (uploads saved before 2026-11-30 have none). */
  fileName?: string;
  /** When the file was uploaded (ISO date-time). */
  uploadedAt?: string;
}

// ---------------- Part Warehouse ----------------

/** Stock value by how long ago a part was last used (million baht), as in the Turn Over charts. */
export const AGE_BUCKETS = ['lt2', 'm2to6', 'm6to12', 'gt12', 'noUsage'] as const;
export type AgeBucket = typeof AGE_BUCKETS[number];
export type Buckets = Record<AgeBucket, number | null>;

/** Product groups of the daily assembly plan, in the chart's stacking order. */
export const PLAN_GROUPS = ['singleLever', 'flushValve', 'auto', 'laser', 'sensor', 'skinPack', 'sparePart', 'shower', 'package', 'manual'] as const;
export type PlanGroup = typeof PLAN_GROUPS[number];

/** A missing part of the month. Qty is against the plan: negative = issued short, positive = issued over. */
export interface MissingPart { partNo: string; qty: number | null }

/** The topics of the monthly entry page that each take a note (shown when hovering that chart's column). */
export const PW_NOTE_KEYS = ['pur', 'inh', 'missing', 'stockDiff', 'count', 'perIssue', 'perCount'] as const;
export type PwNoteKey = typeof PW_NOTE_KEYS[number];

/** Everything Part Warehouse enters once a month (areas/partWarehouse/monthly/YYYY-MM). */
export interface PwMonth {
  month: string;
  /** Turn Over: Purchase Part, by age. Their sum is PUR in "Inventory Purchaser Part & Inhouse". */
  pur: Buckets;
  /** Turn Over: Inhouse, by age. Their sum is WIP. */
  inh: Buckets;
  /** Missing parts of the month; the chart counts the rows. */
  missing: MissingPart[];
  /** Months imported from the old charts have only the count, not the list. */
  missingCount?: number | null;
  /** Stock Diff (Amt), Pur & Wip. */
  stockDiff: number | null;
  /** Plan Count: planned and actual items counted. */
  countPlan: number | null;
  countActual: number | null;
  /** % Performance of the issuing team and the stock-count team, typed as a percentage. */
  perIssue: number | null;
  perCount: number | null;
  /** A note per topic, e.g. why a number looks the way it does. Never drawn on the chart, only in its tooltip. */
  notes?: Partial<Record<PwNoteKey, string>>;
}

/** One day of the assembly plan (areas/partWarehouse/plan/YYYY-MM holds a month of days). */
export interface PwPlanDay { date: string; qty: Partial<Record<PlanGroup, number>>; note?: string }

/** Targets the admin sets in Part Warehouse settings. */
export interface PwTargets {
  /** Missing Part No. & Qty: at most this many parts a month. */
  missingMax: number;
  /** Stock Diff (Amt) target. */
  stockDiff: number;
  /** % Performance target of both teams. */
  per: number;
  /** "Target Item" line of the stock-count team. */
  countItem: number;
  /** Manpower line of the daily assembly plan. */
  manpower: number;
}

/**
 * The columns before January on the charts: earlier year-ends and averages. Each carries
 * the target that applied then, so the lines show the old targets as in the original charts.
 */
export interface PwBaseline {
  id: string;
  label: string;
  /** Which charts show the column: inventory (Turn Over and Inventory), yearly (Missing Part, Stock Diff), avg (% Performance). */
  kind: 'inventory' | 'yearly' | 'avg';
  pur?: Buckets;
  inh?: Buckets;
  missingCount?: number | null;
  missingMax?: number | null;
  stockDiff?: number | null;
  stockDiffTarget?: number | null;
  perIssue?: number | null;
  perIssueTarget?: number | null;
  perCount?: number | null;
  perCountTarget?: number | null;
  countItemTarget?: number | null;
}
