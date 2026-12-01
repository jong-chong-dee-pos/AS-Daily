// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
vi.mock('../../src/firebase', () => ({ auth: {}, db: {} }));
import { makeArtifactRepo } from '../../src/data/artifactRepo';
import type { Repo } from '../../src/data/repo';
import { RepoContext } from '../../src/data/RepoContext';
import { AuthContext } from '../../src/auth/context';
import { AppRoutes } from '../../src/AppRoutes';
import { EntryProd, rowError } from '../../src/pages/EntryProd';
import { monthFigures, otEqHead, yearFigures } from '../../src/calc/prod';
import type { AppUser } from '../../src/types';
import { memDb } from '../pw/memDb';

// Invented figures: the repository is public.
describe('Productivity: department figures (sheet 3, Monthly Overview)', () => {
  it('rounds OT heads up, without float noise', () => {
    expect(otEqHead(0, 20)).toBe(0);
    expect(otEqHead(161, 20)).toBe(2); // 161 ÷ 160 = 1.006 → 2
    expect(otEqHead(320, 20)).toBe(2); // exactly 2
    expect(otEqHead((0.1 + 0.2) * 80, 1)).toBe(3); // 24.000000000000004 ÷ 8 is 3, not 4
    expect(otEqHead(10, 0)).toBe(0);
  });
  it('works out Man Power and Productivity for one month', () => {
    expect(monthFigures({ output: 20_000, days: 20, baseHead: 25, otHours: 500 })).toEqual({
      output: 20_000, days: 20, baseHead: 25, otHours: 500, otEqHead: 4, manPower: 29, productivity: 20_000 / 29 / 20,
    });
    expect(monthFigures({ output: 10, days: 0, baseHead: 0, otHours: 0 }).productivity).toBeNull();
  });
  it('adds a year up from the months typed', () => {
    const y = yearFigures([
      { month: '2026-03', output: 1000, days: 10, baseHead: 10, otHours: 0 },
      { month: '2026-04', output: 3000, days: 20, baseHead: 10, otHours: 160 }, // +1 OT head
      { month: '2025-04', output: 9999, days: 9, baseHead: 9, otHours: 9 }, // another year: ignored
    ], 2026);
    expect(y.months.filter(Boolean)).toHaveLength(2);
    expect(y.months[3]).toMatchObject({ otEqHead: 1, manPower: 11 });
    expect(y.sum).toEqual({ output: 4000, days: 30, otHours: 160, productivity: 4000 / (10 * 10 + 11 * 20) });
    expect(y.avg).toMatchObject({ output: 2000, days: 15, baseHead: 10, manPower: 10.5, productivity: (10 + 3000 / 11 / 20) / 2 });
    expect(yearFigures([], 2026)).toEqual({ months: Array(12).fill(null), sum: null, avg: null });
  });
  it('checks a month row', () => {
    const r = { output: '1,000', days: '20', baseHead: '25', otHours: '0' };
    expect(rowError(r)).toBe('');
    expect(rowError({ output: '', days: '', baseHead: '', otHours: '' })).toBe('');
    expect(rowError({ ...r, otHours: '' })).toBe('กรอกให้ครบ: OT รวม');
    expect(rowError({ ...r, output: '-5' })).toMatch('ต้องเป็นตัวเลขไม่ติดลบ: ยอดผลิตรวม');
    expect(rowError({ ...r, days: '20.5' })).toBe('วันทำงานต้องเป็นจำนวนเต็ม 1–31');
    expect(rowError({ ...r, days: '32' })).toBe('วันทำงานต้องเป็นจำนวนเต็ม 1–31');
    expect(rowError({ ...r, baseHead: '0' })).toBe('Base Head ต้องมากกว่า 0');
  });
});

const admin: AppUser = { uid: 'a', name: 'แอดมิน', email: 'a@x', role: 'admin' };
const viewer: AppUser = { uid: 'v', name: 'ผู้ชม', email: 'v@x', role: 'viewer' };
const wrap = (repo: Repo, ui: React.ReactNode, user: AppUser = admin) => render(
  <AuthContext.Provider value={{ user, noRole: false, loading: false }}>
    <RepoContext.Provider value={repo}><MemoryRouter>{ui}</MemoryRouter></RepoContext.Provider>
  </AuthContext.Provider>,
);
const route = (repo: Repo, url: string, user: AppUser) => render(
  <AuthContext.Provider value={{ user, noRole: false, loading: false }}>
    <RepoContext.Provider value={repo}><MemoryRouter initialEntries={[url]}><AppRoutes /></MemoryRouter></RepoContext.Provider>
  </AuthContext.Provider>,
);

describe('Productivity entry page', () => {
  it('types four figures a month, shows the result, saves only changed months and deletes a cleared one', async () => {
    const { db, store } = memDb();
    const repo = makeArtifactRepo(db) as Repo;
    await repo.saveProdTotal({ month: '2026-02', output: 500, days: 5, baseHead: 10, otHours: 0 });
    wrap(repo, <EntryProd initialYear={2026} />);
    expect(await screen.findByDisplayValue('500')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'บันทึก' })).toBeDisabled();
    const mar = (label: string, v: string) => fireEvent.change(screen.getByLabelText(`${label} Mar`), { target: { value: v } });
    mar('ยอดผลิตรวม', '20000');
    expect(screen.getByText(/กรอกให้ครบ: วันทำงาน, Base Head, OT รวม/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'บันทึก' })).toBeDisabled();
    mar('วันทำงาน', '20'); mar('Base Head', '25'); mar('OT รวม', '500');
    expect(screen.getByLabelText('ยอดผลิตรวม Mar')).toHaveValue('20,000');
    const row = screen.getByRole('rowheader', { name: 'Mar 2026' }).closest('tr')!;
    expect(row).toHaveTextContent('29'); // Man Power = 25 + ROUNDUP(500 ÷ 160)
    expect(row).toHaveTextContent('34.5'); // 20,000 ÷ 29 ÷ 20
    // Clearing February removes it.
    for (const l of ['ยอดผลิตรวม', 'วันทำงาน', 'Base Head', 'OT รวม']) fireEvent.change(screen.getByLabelText(`${l} Feb`), { target: { value: '' } });
    expect(screen.getByText('จะลบเดือนนี้')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
    await screen.findByText('บันทึกแล้ว: Feb, Mar 2026');
    expect(store.has('prodTotal/2026-02')).toBe(false);
    expect(store.get('prodTotal/2026-03')).toMatchObject({ month: '2026-03', output: 20_000, days: 20, baseHead: 25, otHours: 500 });
  });
});

describe('Productivity report', () => {
  const seeded = async () => {
    const { db } = memDb();
    const repo = makeArtifactRepo(db) as Repo;
    await repo.saveProdTotal({ month: '2026-03', output: 1000, days: 10, baseHead: 10, otHours: 0 });
    await repo.saveProdTotal({ month: '2026-04', output: 3000, days: 20, baseHead: 10, otHours: 160 });
    return repo;
  };
  it('shows viewers the sheet 3 rows in its order, with SUM and AVG', async () => {
    route(await seeded(), '/assembly/report/productivity?m=2026-04', viewer);
    expect(await screen.findByText('Monthly Overview')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Productivity' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'ข้อมูล Productivity' })).toBeNull(); // viewers do not enter data
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row').slice(1).map((r) => r.firstChild!.textContent)).toEqual([
      'Production (pcs.)', 'Working time (person-seconds)', 'Base Head (monthly equivalent)', 'OT Working time (person-seconds)',
      'OT Eq. Head (rounded up)', 'Man Power (monthly equivalent)', 'Productivity (pcs/head/day)', 'Actual working days',
    ]);
    expect(within(table).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['2026', 'Mar', 'Apr', 'SUM', 'AVG']);
    const cells = (label: string) => [...within(table).getByText(label).closest('tr')!.querySelectorAll('td.num')].map((c) => c.textContent);
    expect(cells('Working time (person-seconds)')).toEqual(['2,880,000', '5,760,000', '8,640,000', '4,320,000']);
    expect(cells('OT Working time (person-seconds)')).toEqual(['0', '576,000', '576,000', '288,000']);
    expect(cells('Productivity (pcs/head/day)')).toEqual(['10.0', '13.6', '12.5', '11.8']); // SUM = 4,000 ÷ (100 + 220) person-days
    expect(cells('Man Power (monthly equivalent)')).toEqual(['10', '11', '', '10.5']);
  });
  it('an empty year says so and links editors to the entry page', async () => {
    route(await seeded(), '/assembly/report/productivity?y=2025', admin);
    expect(await screen.findByText(/ยังไม่มีข้อมูล Productivity ปี 2025/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ไปหน้ากรอกข้อมูล' })).toHaveAttribute('href', '/assembly/entry/productivity?y=2025');
  });
});
