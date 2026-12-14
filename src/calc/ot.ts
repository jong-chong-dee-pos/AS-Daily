import type { PerEntry } from '../types';

/** One worker's OT on one line on one day. */
export interface OtItem { date: string; lineId: string; workerId: string; hours: number }

/** Flattens the daily %PER rows into one item per worker with OT hours (blank OT is left out). */
export function otItems(rows: Pick<PerEntry, 'date' | 'lineId' | 'workerIds' | 'ot'>[]): OtItem[] {
  return rows.flatMap((r) => r.workerIds.flatMap((workerId, i) => {
    const h = r.ot?.[i];
    return workerId && typeof h === 'number' ? [{ date: r.date, lineId: r.lineId, workerId, hours: h }] : [];
  }));
}

/** Hours rounded to one decimal, the way every OT total is shown. */
export const round1 = (v: number) => Math.round(v * 10) / 10;

export interface PersonOt { workerId: string; hours: number; days: number; lineIds: string[] }

/** Total OT per person in the items, most hours first. `days` counts distinct dates with OT. */
export function otByPerson(items: OtItem[]): PersonOt[] {
  const by = new Map<string, { hours: number; dates: Set<string>; lines: Set<string> }>();
  for (const it of items) {
    const p = by.get(it.workerId) ?? { hours: 0, dates: new Set(), lines: new Set() };
    p.hours += it.hours; p.dates.add(it.date); p.lines.add(it.lineId);
    by.set(it.workerId, p);
  }
  return [...by.entries()].map(([workerId, p]) => ({ workerId, hours: round1(p.hours), days: p.dates.size, lineIds: [...p.lines] }))
    .sort((a, b) => b.hours - a.hours);
}

/** Sum of OT hours of the items that match, or null when none do (shown blank). */
export function otSum(items: OtItem[], keep: (it: OtItem) => boolean): number | null {
  const xs = items.filter(keep);
  return xs.length ? round1(xs.reduce((s, it) => s + it.hours, 0)) : null;
}
