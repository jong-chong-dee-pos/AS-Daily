/**
 * Production Productivity, calculated the way the user's workbook (Production_Productivity) does:
 * sheet 1 = one row per job, sheet 2 = per U-Line per month, sheet 3 = all U-Lines per month,
 * sheet 4 = one MAT per U-Line. Every figure here matches a cell of that workbook.
 */

/** Seconds in a standard 8-hour day (the workbook's "Sec/head/day"). */
export const DAY_SEC = 28_800;

/** Working hours as minutes after midnight: two regular windows, OT from `otFrom` onwards. */
export interface ProdHours { amFrom: number; amTo: number; pmFrom: number; pmTo: number; otFrom: number }
/** The workbook's hours: 08:00–11:45 and 12:25–16:40 (8 h), OT after 17:00. */
export const DEFAULT_HOURS: ProdHours = { amFrom: 480, amTo: 705, pmFrom: 745, pmTo: 1000, otFrom: 1020 };

export interface ProdLine { name: string; baseHead: number | null }
/** The workbook's 25 U-Lines and their Fixed Base Head (blank = none). */
export const DEFAULT_PROD_LINES: ProdLine[] = [
  ['SL1', 1], ['SL2', 1], ['SL3', 1], ['SL4', 1], ['SL5', 1], ['SL6', 1], ['SL7', 1], ['SL8', null], ['SL9', 1],
  ['FV1', null], ['FV2', 1], ['FV3', 1], ['FV4', 1], ['SENSOR FV', 1], ['AUTO1', 1], ['AUTO2', 2], ['ACC', 1],
  ['SKIN PACK', 2], ['SP-TT', 1], ['SENSOR', 2], ['SW1', null], ['SW2', 1], ['SW3', 1], ['LASER MARK 1', 1], ['LASER MARK 2', 1],
].map(([name, baseHead]) => ({ name: name as string, baseHead: baseHead as number | null }));

export interface ProdSettings { lines: ProdLine[]; hours: ProdHours }
export const DEFAULT_PROD_SETTINGS: ProdSettings = { lines: DEFAULT_PROD_LINES, hours: DEFAULT_HOURS };

/** One job as entered (sheet 1). Times are "HH:MM"; `regSec`/`otSec` are fixed when the row is saved. */
export interface ProdRow {
  date: string; jobNo: string; mat: string; line: string;
  man: number; start: string; finish: string; pcs: number;
  manOt: number | null; note: string;
  /** Regular seconds and OT seconds, calculated with the working hours in force when saved. */
  regSec: number; otSec: number;
}

/** "8:20" / "08:20" / "8.20" → minutes; null when not a time. */
export function parseTime(s: string): number | null {
  const m = /^\s*(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]), se = Number(m[3] ?? 0);
  if (h > 23 || mi > 59 || se > 59) return null;
  return h * 60 + mi + se / 60;
}
/** Minutes → "HH:MM", or "HH:MM:SS" when the time has seconds (Excel keeps them). */
export function fmtTime(min: number): string {
  const t = Math.round(min * 60);
  const p = (n: number) => String(n).padStart(2, '0');
  const [h, m, s] = [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60];
  return `${p(h)}:${p(m)}${s ? `:${p(s)}` : ''}`;
}

const overlap = (a: number, b: number, from: number, to: number) => Math.max(0, Math.min(b, to) - Math.max(a, from));

/**
 * Regular and OT seconds of one job (sheet 2 columns U and X). A finish earlier than the start
 * runs past midnight. Regular time is the part inside the two windows; OT is everything after `otFrom`.
 */
export function jobSeconds(startMin: number, finishMin: number, h: ProdHours = DEFAULT_HOURS) {
  const end = finishMin + (finishMin < startMin ? 1440 : 0);
  const reg = Math.round((overlap(startMin, end, h.amFrom, h.amTo) + overlap(startMin, end, h.pmFrom, h.pmTo)) * 60);
  const ot = Math.round(Math.max(0, end - Math.max(startMin, h.otFrom)) * 60);
  return { regSec: reg, otSec: ot };
}

/** A row as typed: every field is still text. */
export interface ProdDraft { date: string; jobNo: string; mat: string; line: string; man: string; start: string; finish: string; pcs: string; note: string; manOt: string }

const num = (s: string) => { const t = s.trim().replace(/,/g, ''); return t === '' ? null : /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN; };
const isWhole = (n: number | null) => n !== null && Number.isInteger(n);

/** Dates as Excel copies them: d/m/yy (Thai years 69 = 2569 = 2026), d/m/yyyy (A.D. or B.E.), or YYYY-MM-DD. */
export function parseDate(s: string): string | null {
  const t = s.trim();
  let y: number, m: number, d: number;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (r) { [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])]; } else {
    r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
    if (!r) return null;
    [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
    if (r[3].length === 2) y = y >= 50 ? 2500 + y - 543 : 2000 + y; // 69 → 2569 B.E. → 2026
    else if (y > 2400) y -= 543;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/**
 * Checks a typed row the way sheet 1 column N does and, when it is complete, returns the job.
 * `error` is a short Thai message (empty when the row is OK).
 */
export function checkRow(d: ProdDraft, lines: string[], h: ProdHours = DEFAULT_HOURS): { error: string; row?: Omit<ProdRow, 'regSec' | 'otSec'> & { regSec: number; otSec: number } } {
  const date = parseDate(d.date);
  if (!d.date.trim()) return { error: 'ไม่มีวันที่' };
  if (!date) return { error: 'วันที่ไม่ถูกต้อง' };
  const line = lines.find((l) => l.toLowerCase() === d.line.trim().toLowerCase());
  if (!d.line.trim()) return { error: 'ไม่มี U-Line' };
  if (!line) return { error: 'U-Line ไม่อยู่ในรายชื่อ' };
  if (!d.mat.trim()) return { error: 'ไม่มี MAT' };
  const man = num(d.man);
  if (man === null) return { error: 'ไม่มี Man' };
  if (!isWhole(man) || man! < 1) return { error: 'Man ต้องเป็นจำนวนเต็ม 1 ขึ้นไป' };
  if (!d.start.trim() || !d.finish.trim()) return { error: 'ไม่มีเวลาเริ่ม/เลิก' };
  const s = parseTime(d.start), f = parseTime(d.finish);
  if (s === null || f === null || s === f) return { error: 'เวลาไม่ถูกต้อง' };
  const pcs = num(d.pcs);
  if (pcs === null) return { error: 'ไม่มีจำนวนชิ้น' };
  if (!isWhole(pcs) || pcs! < 0) return { error: 'จำนวนชิ้นต้องเป็นจำนวนเต็ม' };
  const { regSec, otSec } = jobSeconds(s, f, h);
  if (regSec + otSec <= 0) return { error: 'ช่วงเวลานี้ไม่มีเวลาทำงาน' };
  const manOt = num(d.manOt);
  if (otSec > 0) {
    if (manOt === null) return { error: 'มี OT ต้องกรอก MAN OT' };
    if (!isWhole(manOt) || manOt! <= 0) return { error: 'MAN OT ต้องเป็นจำนวนเต็ม 1 ขึ้นไป' };
  } else if (manOt !== null && manOt !== 0) {
    return { error: Number.isNaN(manOt) ? 'MAN OT ไม่ถูกต้อง' : `ไม่มีเวลา OT (หลัง ${fmtTime(h.otFrom)}) เว้น MAN OT ว่าง` };
  }
  return {
    error: '',
    row: { date, jobNo: d.jobNo.trim(), mat: d.mat.trim(), line, man: man!, start: fmtTime(s), finish: fmtTime(f), pcs: pcs!,
      manOt: otSec > 0 ? manOt : null, note: d.note.trim(), regSec, otSec },
  };
}

/** A saved job back into the table; the date is shown as DD/MM/YYYY like the rest of the app. */
export const toDraft = (r: ProdRow): ProdDraft => ({
  date: `${r.date.slice(8, 10)}/${r.date.slice(5, 7)}/${r.date.slice(0, 4)}`, jobNo: r.jobNo, mat: r.mat, line: r.line, man: String(r.man), start: r.start, finish: r.finish,
  pcs: String(r.pcs), note: r.note, manOt: r.manOt === null ? '' : String(r.manOt),
});

const laborReg = (r: ProdRow) => r.regSec * r.man;
const laborOt = (r: ProdRow) => (r.otSec > 0 ? r.otSec * (r.manOt ?? 0) : 0);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : null);

/** One U-Line in one month (a column of a sheet 2 block). */
export interface LineMonth {
  prod: number; labor: number; baseHead: number | null; otLabor: number; otEqHead: number;
  manPower: number | null; productivity: number | null; days: number;
}

/** Sheet 2 for one line and one month. `rows` are that line's jobs of the month, in entry order. */
export function lineMonth(rows: ProdRow[]): LineMonth | null {
  if (!rows.length) return null;
  const days = new Set(rows.map((r) => r.date)).size;
  // Base head: the Man of the first job with regular time each day, averaged over the line's days.
  const first = new Map<string, number>();
  for (const r of rows) if (r.regSec > 0 && !first.has(r.date)) first.set(r.date, r.man);
  const baseHead = sum([...first.values()]) / days;
  const prod = sum(rows.map((r) => r.pcs)), labor = sum(rows.map(laborReg)), otLabor = sum(rows.map(laborOt));
  const otEqHead = otLabor / (DAY_SEC * days);
  return { prod, labor, baseHead, otLabor, otEqHead, manPower: baseHead + otEqHead,
    productivity: labor + otLabor > 0 ? (prod * DAY_SEC) / (labor + otLabor) : null, days };
}

/** A whole sheet-2 block: 12 months, then SUM and AVG as the workbook defines them. */
export interface LineYear { months: (LineMonth | null)[]; sum: LineMonth | null; avg: LineMonth | null }

const monthOf = (r: ProdRow) => Number(r.date.slice(5, 7)) - 1;

export function lineYear(rows: ProdRow[], fixedBaseHead: number | null): LineYear {
  const months = Array.from({ length: 12 }, (_, i) => lineMonth(rows.filter((r) => monthOf(r) === i)));
  const have = months.filter((m): m is LineMonth => m !== null);
  if (!have.length) return { months, sum: null, avg: null };
  const prod = sum(have.map((m) => m.prod)), labor = sum(have.map((m) => m.labor)), otLabor = sum(have.map((m) => m.otLabor));
  const days = sum(have.map((m) => m.days));
  const otEqHead = otLabor / (DAY_SEC * days);
  // SUM: the fixed base head of the line (not added across months), OT heads weighted by days.
  const total: LineMonth = { prod, labor, otLabor, days, otEqHead, baseHead: fixedBaseHead,
    manPower: fixedBaseHead === null ? null : fixedBaseHead + otEqHead,
    productivity: labor + otLabor > 0 ? (prod * DAY_SEC) / (labor + otLabor) : null };
  const avgOf = (k: keyof LineMonth) => mean(have.map((m) => m[k]).filter((v): v is number => v !== null));
  const avg: LineMonth = { prod: avgOf('prod')!, labor: avgOf('labor')!, otLabor: avgOf('otLabor')!, days: avgOf('days')!,
    otEqHead: avgOf('otEqHead')!, baseHead: fixedBaseHead, manPower: avgOf('manPower'), productivity: avgOf('productivity') };
  return { months, sum: total, avg };
}

/** All U-Lines in one month (a column of sheet 3). */
export interface AllMonth {
  prod: number; labor: number; baseHead: number; otLabor: number; otEqHead: number;
  manPower: number; productivity: number | null; days: number;
}

/**
 * Sheet 3: base head = the total Fixed Base Head of all lines; OT heads = OT person-seconds ÷
 * (8 h × days), rounded up; days = dates with any job; productivity = pieces ÷ man power ÷ days.
 */
export function allMonth(rows: ProdRow[], totalBaseHead: number): AllMonth | null {
  if (!rows.length) return null;
  const days = new Set(rows.map((r) => r.date)).size;
  const prod = sum(rows.map((r) => r.pcs)), labor = sum(rows.map(laborReg)), otLabor = sum(rows.map(laborOt));
  return allFrom(prod, labor, otLabor, days, totalBaseHead);
}
function allFrom(prod: number, labor: number, otLabor: number, days: number, base: number): AllMonth {
  const otEqHead = Math.ceil(round9(otLabor / (DAY_SEC * days)));
  const manPower = base + otEqHead;
  return { prod, labor, otLabor, days, baseHead: base, otEqHead, manPower, productivity: manPower > 0 ? prod / manPower / days : null };
}
/** ROUNDUP must not turn 2.0000000001 (float noise) into 3. */
const round9 = (v: number) => Math.round(v * 1e9) / 1e9;

export interface AllYear { months: (AllMonth | null)[]; sum: AllMonth | null; avg: AllMonth | null }
export function allYear(rows: ProdRow[], totalBaseHead: number): AllYear {
  const months = Array.from({ length: 12 }, (_, i) => allMonth(rows.filter((r) => monthOf(r) === i), totalBaseHead));
  const have = months.filter((m): m is AllMonth => m !== null);
  if (!have.length) return { months, sum: null, avg: null };
  const total = allFrom(sum(have.map((m) => m.prod)), sum(have.map((m) => m.labor)), sum(have.map((m) => m.otLabor)),
    sum(have.map((m) => m.days)), totalBaseHead);
  const avgOf = (k: keyof AllMonth) => mean(have.map((m) => m[k]).filter((v): v is number => v !== null))!;
  const avg: AllMonth = { prod: avgOf('prod'), labor: avgOf('labor'), otLabor: avgOf('otLabor'), days: avgOf('days'), baseHead: totalBaseHead,
    otEqHead: avgOf('otEqHead'), manPower: avgOf('manPower'), productivity: mean(have.map((m) => m.productivity).filter((v): v is number => v !== null)) };
  return { months, sum: total, avg };
}

export const totalBaseHead = (lines: ProdLine[]) => sum(lines.map((l) => l.baseHead ?? 0));

/** Sheet 4: one MAT, per U-Line. */
export interface MatLine { line: string; pcs: number; regSec: number; otSec: number; labor: number; otLabor: number; total: number; personDays: number; productivity: number | null; jobs: number }
export function matByLine(rows: ProdRow[], mat: string, lineOrder: string[]): MatLine[] {
  const want = mat.trim().toLowerCase();
  const hits = rows.filter((r) => r.mat.toLowerCase() === want);
  const names = [...new Set(hits.map((r) => r.line))].sort((a, b) => idx(lineOrder, a) - idx(lineOrder, b));
  return names.map((line) => {
    const rs = hits.filter((r) => r.line === line);
    const labor = sum(rs.map(laborReg)), otLabor = sum(rs.map(laborOt)), total = labor + otLabor;
    return { line, pcs: sum(rs.map((r) => r.pcs)), regSec: sum(rs.map((r) => r.regSec)), otSec: sum(rs.map((r) => r.otSec)),
      labor, otLabor, total, personDays: total / DAY_SEC, productivity: total > 0 ? sum(rs.map((r) => r.pcs)) / (total / DAY_SEC) : null, jobs: rs.length };
  });
}
const idx = (order: string[], v: string) => { const i = order.indexOf(v); return i < 0 ? 999 : i; };
