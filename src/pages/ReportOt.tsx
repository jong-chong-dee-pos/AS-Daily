import { useMemo, useState } from 'react';
import { useReportData, type ReportData } from '../data/useReportData';
import { datesIn, monthsIn } from '../calc/period';
import { otByPerson, otItems, otSum, round1, type OtItem } from '../calc/ot';
import type { Period } from '../types';
import { FilterBar } from '../ui/FilterBar';
import { usePeriod } from '../ui/usePeriod';
import { fmtDate, fmtMonth, fmtNum, MONTHS } from '../ui/format';
import { ExportButtons } from '../ui/ExportButtons';
import { workerLabel } from '../ui/labels';
import type { SheetSpec } from '../export/excel';
import { yearOf } from '../ui/ExcelCharts';
import { PwChart, type PwPoint } from '../ui/PwCharts';

const WD = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** Hours with one decimal; blank when there is no OT. */
const hrs = (v: number | null) => (v === null ? '' : fmtNum(v, 1));

export function ReportOt() {
  const [period, setPeriod] = usePeriod();
  const { data, error } = useReportData(period);
  const year = yearOf(period);
  const yearData = useReportData({ kind: 'year', year });
  // Lines with OT in the chosen period; the charts follow them over the whole year.
  const periodLines = useMemo(() => (data ? new Set(otItems(data.perOt ?? []).map((it) => it.lineId)) : null), [data]);
  const monthly = useMemo(() => (yearData.data && periodLines ? otMonthByLine(yearData.data, year, periodLines) : null), [yearData.data, year, periodLines]);
  const r = useMemo(() => (data ? buildOtReport(data, period, monthly ?? undefined) : null), [data, period, monthly]);
  return (
    <section>
      <div className="page-head"><h1>OT</h1><span className="muted">ชั่วโมงทำงานล่วงเวลา (ชม.) จากหน้าข้อมูลรายวัน</span></div>
      <FilterBar value={period} onChange={setPeriod}>
        {r && <ExportButtons name={`OT_${periodName(period)}`} sheets={r.sheets} target="report-ot" />}
      </FilterBar>
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="empty">กำลังโหลด…</p>}
      {r && (
        <div id="report-ot">
          {monthly && monthly.lines.length > 0 && <OtCharts m={monthly} />}
          <div className="section-row" style={{ marginTop: 8 }}>
            <h2 className="section-title">สรุป OT รายคน <small>{r.title}</small></h2>
            <span className="muted">OT รวม <b>{fmtNum(r.total, 1)}</b> ชม. · {r.people.length} คน</span>
          </div>
          <div className="tablewrap">
            <table className="ot-summary">
              <thead><tr><th className="num" style={{ width: 72 }}>ลำดับ</th><th>พนักงาน</th><th>ไลน์</th><th className="num">จำนวนวันที่มี OT</th><th className="num">OT รวม (ชม.)</th></tr></thead>
              <tbody>
                {r.people.map((p, i) => (
                  <tr key={p.workerId}>
                    <td className="num">{i + 1}</td><td>{p.name}</td><td>{p.lines}</td>
                    <td className="num">{p.days}</td><td className="num"><b>{fmtNum(p.hours, 1)}</b></td>
                  </tr>
                ))}
                {r.people.length === 0 && <tr><td colSpan={5} className="hint">ไม่มี OT ในช่วงนี้</td></tr>}
              </tbody>
              {r.people.length > 0 && <tfoot><tr><td /><td>รวม {r.people.length} คน</td><td /><td className="num">{r.dayCount}</td><td className="num">{fmtNum(r.total, 1)}</td></tr></tfoot>}
            </table>
          </div>

          <div className="section-row">
            <h2 className="section-title">OT {r.byMonth ? 'รายเดือน' : 'รายวัน'} แยกตามไลน์ <small>{r.title}</small></h2>
            <span className="muted">ชี้เมาส์ที่ตัวเลขเพื่อดูชื่อพนักงาน</span>
          </div>
          {r.lines.length === 0 ? <p className="empty">ไม่มี OT ในช่วงนี้</p> : <>
          <div className="tablewrap tall">
            <table className="pertable ot-daily">
              <thead><tr>
                <th className="sticky-col">{r.byMonth ? 'เดือน' : 'วันที่'}</th>
                {r.lines.map((l) => <th key={l.id} className="num">{l.code}</th>)}
                <th className="num">รวม</th>
              </tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.key}>
                    <td className={`sticky-col ${row.sunday ? 'wk' : ''}`}>{row.label}{row.sub && <span className="hint"> {row.sub}</span>}</td>
                    {row.cells.map((c, j) => <td key={j} className={`num ${row.sunday ? 'wk' : ''}`} title={c.who || undefined}>{hrs(c.v)}</td>)}
                    <td className={`num ${row.sunday ? 'wk' : ''}`}><b>{hrs(row.total)}</b></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr>
                <td className="sticky-col">รวม</td>
                {r.lineTotals.map((v, j) => <td key={j} className="num">{hrs(v)}</td>)}
                <td className="num">{fmtNum(r.total, 1)}</td>
              </tr></tfoot>
            </table>
          </div>
          <p className="legend-dots" style={{ marginTop: 6 }}>
            <span><i style={{ background: '#eef0f5' }} />วันอาทิตย์</span>
            <span>แสดงเฉพาะไลน์ที่มี OT ในช่วงนี้ · ช่องว่าง = ไม่มี OT · ตัวเลขเป็นชั่วโมง รวมทุกคนในไลน์</span>
          </p>
          </>}
        </div>
      )}
    </section>
  );
}

export const periodName = (p: Period) =>
  p.kind === 'year' ? String(p.year) : p.kind === 'month' ? p.month : `${p.from}_${p.to}`;
const periodTitle = (p: Period) =>
  p.kind === 'month' ? fmtMonth(p.month) : p.kind === 'year' ? `ปี ${p.year}` : `${fmtDate(p.from)} – ${fmtDate(p.to)}`;

export interface OtReport {
  title: string; byMonth: boolean; total: number; dayCount: number;
  people: { workerId: string; name: string; lines: string; days: number; hours: number }[];
  lines: { id: string; code: string }[];
  rows: { key: string; label: string; sub: string; sunday: boolean; cells: { v: number | null; who: string }[]; total: number | null }[];
  lineTotals: (number | null)[];
  sheets: SheetSpec[];
}

/**
 * The OT report: a total per person for the period, and a table of days (months in a
 * year view) × lines. Names always come from Settings; records keep only worker ids.
 */
export function buildOtReport(d: ReportData, p: Period, monthly?: OtMonthly): OtReport {
  const items = otItems(d.perOt ?? []);
  const name = (id: string) => workerLabel(d.workers, id);
  const lineCode = (id: string) => d.lines.find((l) => l.id === id)?.code ?? id;
  // Only lines with OT in the period, in the Settings order, so the table stays readable on one screen.
  const lines = d.lines.filter((l) => items.some((it) => it.lineId === l.id)).map((l) => ({ id: l.id, code: l.code }));
  for (const id of new Set(items.map((it) => it.lineId))) if (!lines.some((l) => l.id === id)) lines.push({ id, code: id });
  const order = (id: string) => { const i = lines.findIndex((l) => l.id === id); return i < 0 ? 999 : i; };
  const people = otByPerson(items).map((x) => ({
    workerId: x.workerId, name: name(x.workerId), days: x.days, hours: x.hours,
    lines: [...x.lineIds].sort((a, b) => order(a) - order(b)).map(lineCode).join(', '),
  }));
  const byMonth = p.kind === 'year';
  const cols = byMonth ? monthsIn(p) : datesIn(p);
  const inCol = (c: string) => (it: OtItem) => (byMonth ? it.date.startsWith(c) : it.date === c);
  const who = (xs: OtItem[]) => {
    const per = otByPerson(xs);
    return per.map((x) => `${name(x.workerId)}: ${fmtNum(x.hours, 1)} ชม.`).join('\n');
  };
  const rows = cols.map((c) => {
    const here = items.filter(inCol(c));
    return {
      key: c,
      label: byMonth ? MONTHS[Number(c.slice(5)) - 1] : fmtDate(c),
      sub: byMonth ? '' : WD[dow(c)],
      sunday: !byMonth && dow(c) === 0,
      cells: lines.map((l) => { const xs = here.filter((it) => it.lineId === l.id); return { v: otSum(xs, () => true), who: who(xs) }; }),
      total: otSum(here, () => true),
    };
  });
  const lineTotals = lines.map((l) => otSum(items, (it) => it.lineId === l.id));
  const total = otSum(items, () => true) ?? 0;
  const dayCount = new Set(items.map((it) => `${it.date}|${it.workerId}`)).size;
  const title = periodTitle(p);
  const sheets: SheetSpec[] = [
    { name: 'สรุป OT รายคน', rows: [
      [`สรุป OT รายคน ${title}`], ['ลำดับ', 'พนักงาน', 'ไลน์', 'จำนวนวันที่มี OT', 'OT รวม (ชม.)'],
      ...people.map((x, i) => [i + 1, x.name, x.lines, x.days, x.hours]),
      ['', `รวม ${people.length} คน`, '', dayCount, total],
    ] },
    { name: byMonth ? 'OT รายเดือน' : 'OT รายวัน', rows: [
      [`OT ${byMonth ? 'รายเดือน' : 'รายวัน'} แยกตามไลน์ ${title}`], [byMonth ? 'เดือน' : 'วันที่', ...lines.map((l) => l.code), 'รวม'],
      ...rows.map((r) => [byMonth ? r.label : `${r.label} (${r.sub})`, ...r.cells.map((c) => c.v), r.total]),
      ['รวม', ...lineTotals, total],
    ] },
    { name: 'OT รายการ', rows: [
      [`OT รายคนรายวัน ${title}`], ['วันที่', 'ไลน์', 'พนักงาน', 'OT (ชม.)'],
      ...[...items].sort((a, b) => a.date.localeCompare(b.date) || order(a.lineId) - order(b.lineId))
        .map((it) => [fmtDate(it.date), lineCode(it.lineId), name(it.workerId), it.hours]),
    ] },
    ...(monthly ? [{ name: 'OT รายเดือนแยกไลน์', rows: [
      [`OT รายเดือนแยกตาม U-Line ปี ${monthly.year} (ชม.)`], ['U-Line', ...MONTHS, 'รวม'],
      ...monthly.lines.map((l) => [l.code, ...monthly.byLine[l.id], round1(monthly.byLine[l.id].reduce<number>((a, v) => a + (v ?? 0), 0))]),
      ['ทุกไลน์รวม', ...monthly.all, round1(monthly.all.reduce<number>((a, v) => a + (v ?? 0), 0))],
    ] }, { name: 'OT สะสมแยกไลน์', rows: [
      [`OT สะสมตั้งแต่ Jan แยกตาม U-Line ปี ${monthly.year} (ชม.)`], ['U-Line', ...MONTHS],
      ...monthly.lines.map((l) => [l.code, ...otMonthPoints(monthly, true).map((p) => (typeof p[l.id] === 'number' ? p[l.id] as number : null))]),
    ] }] : []),
  ];
  return { title, byMonth, total, dayCount, people, lines, rows, lineTotals, sheets };
}

export interface OtMonthly {
  year: number;
  /** Lines with OT in the year, in the Settings order. */
  lines: { id: string; code: string }[];
  /** Hours per month (Jan–Dec) for each line; null = no OT that month. */
  byLine: Record<string, (number | null)[]>;
  all: (number | null)[];
}

/** OT hours per month of the year, for every line with OT and for all lines together. */
export function otMonthByLine(d: ReportData, year: number, only?: Set<string>): OtMonthly {
  const items = otItems(d.perOt ?? []).filter((it) => it.date.startsWith(String(year)) && (!only || only.has(it.lineId)));
  const months = monthsIn({ kind: 'year', year });
  const lines = d.lines.filter((l) => items.some((it) => it.lineId === l.id)).map((l) => ({ id: l.id, code: l.code }));
  for (const id of new Set(items.map((it) => it.lineId))) if (!lines.some((l) => l.id === id)) lines.push({ id, code: id });
  const byLine = Object.fromEntries(lines.map((l) => [l.id, months.map((m) => otSum(items, (it) => it.lineId === l.id && it.date.startsWith(m)))]));
  return { year, lines, byLine, all: months.map((m) => otSum(items, (it) => it.date.startsWith(m))) };
}

/**
 * Distinct colours for the U-Lines on the OT charts, starting with the system violet and blue.
 * Up to 20 lines get their own colour; more lines repeat from the start.
 */
export const LINE_COLORS = ['#5b3fe0', '#2f8fe8', '#0a8f7a', '#ee9200', '#e5383b', '#8e5bd8', '#17a2b8', '#7bbf3a', '#d6336c', '#a0522d',
  '#3949ab', '#00897b', '#f4b400', '#ff7043', '#6d4c41', '#c2185b', '#5c6bc0', '#26a69a', '#9e9d24', '#78909c'];

/** Index of the last month (0–11) with any OT, or -1. */
const lastMonth = (m: OtMonthly) => m.all.reduce<number>((k, v, i) => (v !== null ? i : k), -1);

/**
 * Chart points Jan–Dec, one field per line id. Up to the latest month with OT a month without OT
 * counts 0 (so each line stays one unbroken line); later months are left empty.
 * `cumulative` turns each value into the running total from January (December = the year's total).
 */
export function otMonthPoints(m: OtMonthly, cumulative = false): PwPoint[] {
  const last = lastMonth(m);
  const run: Record<string, number> = {};
  return MONTHS.map((name, i) => {
    const p: PwPoint = { name };
    if (i > last) return p;
    for (const l of m.lines) {
      const v = m.byLine[l.id][i] ?? 0;
      run[l.id] = round1((run[l.id] ?? 0) + v);
      p[l.id] = cumulative ? run[l.id] : v;
    }
    return p;
  });
}

/** OT of the year per line (one bar per U-Line). */
export function otYearByLine(m: OtMonthly): PwPoint[] {
  return m.lines.map((l) => ({ name: l.code, id: l.id, ot: round1(m.byLine[l.id].reduce<number>((a, v) => a + (v ?? 0), 0)) }));
}

/**
 * Monthly OT and the running total, one line per U-Line, plus the year's total per U-Line.
 * The picker narrows the two line charts to one U-Line (its values are then written on the chart).
 */
function OtCharts({ m }: { m: OtMonthly }) {
  const [pick, setPick] = useState('');
  const lineId = m.lines.some((l) => l.id === pick) ? pick : '';
  const all = m.lines.map((l, i) => ({ key: l.id, name: l.code, color: LINE_COLORS[i % LINE_COLORS.length], dots: true }));
  const shown = lineId ? all.filter((s) => s.key === lineId) : all;
  const code = lineId ? m.lines.find((l) => l.id === lineId)!.code : '';
  const who = lineId ? `U-Line ${code}` : 'ทุก U-Line';
  const hint = lineId ? 'ชั่วโมง' : 'ชั่วโมง · ชี้เมาส์ที่เดือนเพื่อดูตัวเลขของแต่ละไลน์';
  // One line chosen: its values are written on the chart, months with 0 left unlabelled.
  const withLabel = (pts: PwPoint[]) => (lineId ? pts.map((p) => ({ ...p, lbl: typeof p[lineId] === 'number' && p[lineId] !== 0 ? p[lineId] : null })) : pts);
  const label = lineId ? 'lbl' : undefined;
  const year = otYearByLine(m);
  return (
    <>
      <div className="toolbar ot-line-pick" style={{ marginTop: 4 }}>
        <label>U-Line <select aria-label="เลือก U-Line ของกราฟ OT" value={lineId} onChange={(e) => setPick(e.target.value)}>
          <option value="">ทุกไลน์</option>
          {m.lines.map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}
        </select></label>
        <span className="hint">กราฟแสดง Jan–Dec ของปี {m.year} · แสดงเฉพาะไลน์ที่มี OT ในช่วงที่เลือก ({m.lines.length} ไลน์)</span>
      </div>
      <div className="charts single">
        <PwChart title={`OT รายเดือน ${m.year} · ${who}`} sub={hint} data={withLabel(otMonthPoints(m))} lines={shown} labelKey={label} digits={1} height={360} />
        <PwChart title={`OT สะสม ${m.year} · ${who}`} sub={`${hint} · ยอดสะสมตั้งแต่ Jan (เดือนล่าสุด = ยอดรวมถึงเดือนนั้น)`}
          data={withLabel(otMonthPoints(m, true))} lines={shown} labelKey={label} digits={1} height={360} />
        <PwChart title={`OT รวมทั้งปี ${m.year} แยกตาม U-Line`} sub="ชั่วโมง · ยอดรวม Jan ถึงเดือนล่าสุดที่มีข้อมูล"
          data={year} bars={[{ key: 'ot', name: 'OT รวมทั้งปี (ชม.)', color: '#5b3fe0' }]} digits={1} height={320}
          colorOf={lineId ? (p) => (p.id === lineId ? undefined : '#c9c6dc') : undefined} />
      </div>
    </>
  );
}
