/**
 * Production Productivity for the whole department, the way sheet 3 (Monthly Overview) of the user's
 * workbook works it out. Four figures are typed per month; the system works out the rest:
 *   OT Eq. Head  = ROUNDUP(OT person-hours ÷ (8 × working days))
 *   Man Power    = Base Head + OT Eq. Head
 *   Productivity = output ÷ Man Power ÷ working days   (pieces per person per day)
 */

/** Hours in a standard working day (the workbook's 28,800 seconds). */
export const DAY_HOURS = 8;

/** What is typed for one month (prodTotal/YYYY-MM). */
export interface ProdTotal { month: string; output: number; days: number; baseHead: number; otHours: number }

export interface ProdFigures {
  output: number; days: number; baseHead: number; otHours: number;
  otEqHead: number; manPower: number; productivity: number | null;
}

/** ROUNDUP must not turn 2.0000000001 (float noise) into 3. */
const round9 = (v: number) => Math.round(v * 1e9) / 1e9;

export function otEqHead(otHours: number, days: number): number {
  return days > 0 ? Math.ceil(round9(otHours / (DAY_HOURS * days))) : 0;
}

export function monthFigures(t: Omit<ProdTotal, 'month'>): ProdFigures {
  const ot = otEqHead(t.otHours, t.days);
  const manPower = t.baseHead + ot;
  return {
    output: t.output, days: t.days, baseHead: t.baseHead, otHours: t.otHours, otEqHead: ot, manPower,
    productivity: manPower > 0 && t.days > 0 ? t.output / manPower / t.days : null,
  };
}

export interface ProdYear {
  months: (ProdFigures | null)[];
  /** Totals; the year's Productivity is output ÷ person-days (Man Power × days of each month). Head counts are left blank. */
  sum: { output: number; days: number; otHours: number; productivity: number | null } | null;
  avg: ProdFigures | null;
}

/** One year (Jan–Dec) from the typed months; months of other years are ignored. */
export function yearFigures(totals: ProdTotal[], year: number): ProdYear {
  const months = Array.from({ length: 12 }, (_, i) => {
    const t = totals.find((x) => x.month === `${year}-${String(i + 1).padStart(2, '0')}`);
    return t ? monthFigures(t) : null;
  });
  const have = months.filter((m): m is ProdFigures => m !== null);
  if (!have.length) return { months, sum: null, avg: null };
  const total = (k: keyof ProdFigures) => have.reduce((a, m) => a + (m[k] ?? 0), 0);
  const personDays = have.reduce((a, m) => a + m.manPower * m.days, 0);
  const prods = have.map((m) => m.productivity).filter((v): v is number => v !== null);
  const mean = (k: keyof ProdFigures) => total(k) / have.length;
  return {
    months,
    sum: { output: total('output'), days: total('days'), otHours: total('otHours'), productivity: personDays > 0 ? total('output') / personDays : null },
    avg: {
      output: mean('output'), days: mean('days'), baseHead: mean('baseHead'), otHours: mean('otHours'),
      otEqHead: mean('otEqHead'), manPower: mean('manPower'), productivity: prods.length ? prods.reduce((a, b) => a + b, 0) / prods.length : null,
    },
  };
}
