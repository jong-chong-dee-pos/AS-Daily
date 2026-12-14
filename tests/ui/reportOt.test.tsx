// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { buildOtReport, ReportOt } from '../../src/pages/ReportOt';
import { otByPerson, otItems } from '../../src/calc/ot';
import type { ReportData } from '../../src/data/useReportData';
import { RepoContext } from '../../src/data/RepoContext';
import { fakeRepo, L } from './fakeRepo';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const workers = [{ id: 'w1', name: 'สมชาย', active: true }, { id: 'w2', name: 'สมหญิง', active: true }, { id: 'w3', name: 'สมศรี', active: false }];
const rows = [
  { date: '2026-11-02', lineId: 'sl1', workerIds: ['w1', 'w2'], per: 120, ot: [1.5, null] },
  { date: '2026-11-03', lineId: 'sl1', workerIds: ['w1'], per: null, ot: [2.25] },
  { date: '2026-11-03', lineId: 'sl2', workerIds: ['w2', 'w3'], per: 110, ot: [1, 3] },
  { date: '2026-10-31', lineId: 'sl2', workerIds: ['w2'], per: 110, ot: [4] },
];
const base: ReportData = {
  lines: [L('sl1', 'A'), L('sl2', 'A'), L('sl3', 'B', { active: false })], workers, per: [], perOt: rows,
  lot: [], cost: [], summaries: [], targets: [], prevYear: { lot: [], summaries: [], yearSummary: null },
};

describe('OT calc', () => {
  it('skips blank OT and sums per person, most hours first', () => {
    expect(otItems(rows)).toHaveLength(5);
    expect(otByPerson(otItems(rows)).map((p) => [p.workerId, p.hours, p.days])).toEqual([['w2', 5, 2], ['w1', 3.8, 2], ['w3', 3, 1]]);
  });
});

describe('buildOtReport', () => {
  it('month view: people summary and day × line table, totals to one decimal', () => {
    const month = { ...base, perOt: rows.filter((r) => r.date.startsWith('2026-11')) };
    const r = buildOtReport(month, { kind: 'month', month: '2026-11' });
    expect(r.people.map((p) => [p.name, p.hours, p.days, p.lines])).toEqual([['สมชาย', 3.8, 2, 'SL1'], ['สมศรี', 3, 1, 'SL2'], ['สมหญิง', 1, 1, 'SL2']]);
    expect(r.total).toBe(7.8);
    expect(r.lines.map((l) => l.code)).toEqual(['SL1', 'SL2']); // only lines with OT
    expect(r.rows).toHaveLength(30);
    expect(r.rows[2].cells.map((c) => c.v)).toEqual([2.3, 4]);
    expect(r.rows[2].cells[1].who).toBe('สมศรี: 3.0 ชม.\nสมหญิง: 1.0 ชม.');
    expect(r.rows[2].total).toBe(6.3);
    expect(r.rows[0].cells.map((c) => c.v)).toEqual([null, null]);
    expect(r.rows[0].sunday).toBe(true); // 1 Nov 2026 is a Sunday
    expect(r.lineTotals).toEqual([3.8, 4]);
    expect(r.sheets.map((s) => s.name)).toEqual(['สรุป OT รายคน', 'OT รายวัน', 'OT รายการ']);
  });
  it('year view groups by month', () => {
    const r = buildOtReport(base, { kind: 'year', year: 2026 });
    expect(r.byMonth).toBe(true);
    expect(r.rows).toHaveLength(12);
    expect(r.rows[9].total).toBe(4);
    expect(r.rows[10].total).toBe(7.8);
  });
  it('page shows names from Settings', async () => {
    const repo = fakeRepo({ lines: base.lines, workers, per: rows as never });
    render(<RepoContext.Provider value={repo}><MemoryRouter initialEntries={['/assembly/report/ot?m=2026-11']}><ReportOt /></MemoryRouter></RepoContext.Provider>);
    await waitFor(() => screen.getByText('สรุป OT รายคน'));
    expect(screen.getAllByText('สมชาย').length).toBeGreaterThan(0);
    expect(screen.getByText('รวม 3 คน')).toBeTruthy();
  });
});

describe('OT monthly chart by U-Line', () => {
  it('sums each line per month, lists only lines with OT, and all lines together', async () => {
    const { otMonthByLine, otMonthPoints, otYearByLine } = await import('../../src/pages/ReportOt');
    const m = otMonthByLine(base, 2026);
    expect(m.lines.map((l) => l.code)).toEqual(['SL1', 'SL2']);
    expect(m.byLine.sl1[10]).toBe(3.8);
    expect(m.byLine.sl2[9]).toBe(4);
    expect(m.byLine.sl2[10]).toBe(4);
    expect(m.all[10]).toBe(7.8);
    expect(m.all[0]).toBeNull();
    const pts = otMonthPoints(m);
    expect(pts).toHaveLength(12);
    expect(pts[0]).toMatchObject({ sl1: 0, sl2: 0 }); // before the latest month: 0, one unbroken line
    expect(pts[9]).toMatchObject({ sl1: 0, sl2: 4 });
    expect(pts[10]).toMatchObject({ name: 'Nov', sl1: 3.8, sl2: 4 });
    expect(pts[11]).toEqual({ name: 'Dec' }); // after the latest month: empty
    const cum = otMonthPoints(m, true);
    expect(cum[9]).toMatchObject({ sl1: 0, sl2: 4 });
    expect(cum[10]).toMatchObject({ sl1: 3.8, sl2: 8 });
    expect(otYearByLine(m)).toEqual([{ name: 'SL1', id: 'sl1', ot: 3.8 }, { name: 'SL2', id: 'sl2', ot: 8 }]);
    expect(otMonthByLine(base, 2026, new Set(['sl2'])).lines.map((l) => l.code)).toEqual(['SL2']);
    const r = buildOtReport(base, { kind: 'year', year: 2026 }, m);
    const sheet = r.sheets.find((s) => s.name === 'OT รายเดือนแยกไลน์')!;
    expect(sheet.rows[1]).toEqual(['U-Line', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'รวม']);
    expect(sheet.rows.at(-1)!.at(-1)).toBe(11.8);
  });
});
