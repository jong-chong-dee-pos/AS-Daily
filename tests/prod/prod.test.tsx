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
import { EntryProd } from '../../src/pages/EntryProd';
import { ProdSettingsSection } from '../../src/pages/ProdSettings';
import {
  allMonth, allYear, checkRow, DEFAULT_HOURS, jobSeconds, lineMonth, lineYear, matByLine, parseDate, parseTime,
  type ProdDraft, type ProdRow,
} from '../../src/calc/prod';
import type { AppUser } from '../../src/types';
import { memDb } from '../pw/memDb';

// Invented jobs: the repository is public.
const LINES = ['L1', 'L2'];
const d = (p: Partial<ProdDraft>): ProdDraft => ({ date: '2026-03-02', jobNo: 'J1', mat: 'M-1', line: 'L1', man: '2', start: '08:00', finish: '16:40', pcs: '100', note: '', manOt: '', ...p });
const job = (p: Partial<ProdDraft>): ProdRow => { const c = checkRow(d(p), LINES); if (!c.row) throw new Error(c.error); return c.row; };
const t = (s: string) => parseTime(s)!;

describe('Productivity: one job (sheet 1 and sheet 2 helper columns)', () => {
  it('counts regular time only inside the two windows and OT from 17:00', () => {
    expect(jobSeconds(t('08:00'), t('16:40'))).toEqual({ regSec: 28_800, otSec: 0 });
    expect(jobSeconds(t('07:30'), t('12:00'))).toEqual({ regSec: 225 * 60, otSec: 0 }); // before 8:00 and the lunch break do not count
    expect(jobSeconds(t('16:00'), t('19:30'))).toEqual({ regSec: 40 * 60, otSec: 150 * 60 }); // 16:40–17:00 counts as neither
    expect(jobSeconds(t('22:00'), t('02:00'))).toEqual({ regSec: 0, otSec: 4 * 3600 }); // past midnight
    expect(jobSeconds(t('09:35:20'), t('09:35:50'))).toEqual({ regSec: 30, otSec: 0 }); // seconds kept, as in Excel
    expect(jobSeconds(t('08:00'), t('09:00'), { ...DEFAULT_HOURS, amFrom: 510 }).regSec).toBe(30 * 60);
  });
  it('reads dates the way Excel copies them', () => {
    expect(parseDate('1/8/69')).toBe('2026-08-01'); // Thai year 2569
    expect(parseDate('01/08/2569')).toBe('2026-08-01');
    expect(parseDate('1/8/2026')).toBe('2026-08-01');
    expect(parseDate('2026-08-01')).toBe('2026-08-01');
    expect(parseDate('31/2/69')).toBeNull();
  });
  it('checks a row like column N', () => {
    expect(checkRow(d({ line: 'X' }), LINES).error).toBe('U-Line ไม่อยู่ในรายชื่อ');
    expect(checkRow(d({ man: '1.5' }), LINES).error).toMatch('Man ต้องเป็นจำนวนเต็ม');
    expect(checkRow(d({ finish: '19:00' }), LINES).error).toBe('มี OT ต้องกรอก MAN OT');
    expect(checkRow(d({ manOt: '1' }), LINES).error).toMatch('ไม่มีเวลา OT');
    expect(checkRow(d({ manOt: '0' }), LINES).error).toBe('');
    expect(checkRow(d({ start: '06:00', finish: '07:30' }), LINES).error).toBe('ช่วงเวลานี้ไม่มีเวลาทำงาน');
    expect(checkRow(d({ line: 'l2', pcs: '1,200' }), LINES).row).toMatchObject({ line: 'L2', pcs: 1200 });
  });
});

describe('Productivity: monthly figures (sheets 2, 3 and 4)', () => {
  const rows = [
    job({ date: '2026-03-02', man: '2', pcs: '400' }),
    job({ date: '2026-03-02', man: '3', start: '13:00', finish: '16:40', pcs: '50' }), // not the day's first job: base head stays 2
    job({ date: '2026-03-03', man: '1', finish: '19:00', manOt: '2', pcs: '300' }), // 2 h OT × 2 people
    job({ date: '2026-03-03', line: 'L2', mat: 'M-2', man: '4', pcs: '1000' }),
    job({ date: '2026-04-01', man: '2', pcs: '200' }),
  ];
  it('one U-Line in one month', () => {
    const m = lineMonth(rows.filter((r) => r.line === 'L1' && r.date < '2026-04'))!;
    expect(m.prod).toBe(750);
    expect(m.labor).toBe(28_800 * 2 + 13_200 * 3 + 28_800);
    expect(m.otLabor).toBe(7200 * 2);
    expect(m.days).toBe(2);
    expect(m.baseHead).toBe(1.5); // (2 + 1) / 2 days
    expect(m.otEqHead).toBeCloseTo(14_400 / (28_800 * 2), 12);
    expect(m.productivity).toBeCloseTo((750 * 28_800) / (m.labor + m.otLabor), 9);
  });
  it('the year block: SUM uses the fixed base head; AVG averages the months', () => {
    const y = lineYear(rows.filter((r) => r.line === 'L1'), 3);
    expect(y.months[2]?.prod).toBe(750);
    expect(y.months[3]?.prod).toBe(200);
    expect(y.sum).toMatchObject({ prod: 950, days: 3, baseHead: 3 });
    expect(y.sum!.otEqHead).toBeCloseTo(14_400 / (28_800 * 3), 12);
    expect(y.avg!.prod).toBe(475);
    expect(lineYear([], 1)).toEqual({ months: Array(12).fill(null), sum: null, avg: null });
  });
  it('all U-Lines: total fixed base head, OT heads rounded up, pieces ÷ man power ÷ days', () => {
    const m = allMonth(rows.filter((r) => r.date < '2026-04'), 5)!;
    expect(m).toMatchObject({ prod: 1750, days: 2, baseHead: 5, otEqHead: 1, manPower: 6 });
    expect(m.productivity).toBeCloseTo(1750 / 6 / 2, 12);
    const y = allYear(rows, 5);
    expect(y.sum).toMatchObject({ prod: 1950, days: 3, otEqHead: 1, manPower: 6 });
    expect(y.avg!.prod).toBe(975);
  });
  it('MAT search per U-Line', () => {
    const r = matByLine(rows, 'm-1', LINES);
    expect(r.map((x) => [x.line, x.pcs, x.jobs])).toEqual([['L1', 950, 4]]);
    expect(r[0].productivity).toBeCloseTo(950 / (r[0].total / 28_800), 9);
    expect(matByLine(rows, 'nope', LINES)).toEqual([]);
  });
});

const admin: AppUser = { uid: 'a', name: 'แอดมิน', email: 'a@x', role: 'admin' };
const viewer: AppUser = { uid: 'v', name: 'ผู้ชม', email: 'v@x', role: 'viewer' };
const wrap = (repo: Repo, ui: React.ReactNode, user: AppUser = admin) => render(
  <AuthContext.Provider value={{ user, noRole: false, loading: false }}>
    <RepoContext.Provider value={repo}><MemoryRouter>{ui}</MemoryRouter></RepoContext.Provider>
  </AuthContext.Provider>,
);
const pasteInto = (el: HTMLElement, text: string) => fireEvent.paste(el, { clipboardData: { getData: () => text } });

describe('Productivity data entry page', () => {
  it('pastes a block from Excel: each job lands on its own day, other months go to theirs', async () => {
    const { db, store } = memDb();
    const repo = makeArtifactRepo(db) as Repo;
    await repo.saveProdSettings({ lines: [{ name: 'L1', baseHead: 2 }, { name: 'L2', baseHead: 1 }], hours: DEFAULT_HOURS });
    wrap(repo, <EntryProd initialMonth="2026-03" />);
    pasteInto(await screen.findByRole('button', { name: '+ เพิ่มงาน' }), [
      'DATE\tJOB No.\tMAT\tU-Line\tMan\tSTART\tFINISH\tPiece (Pcs)\tหมายเหตุ\tMAN OT',
      '2/3/69\t111\tM-1\tL1\t2\t8:00\t16:40\t1,000\t\t',
      '3/3/69\t112\tM-2\tL2\t1\t08:00\t19:00\t300\tด่วน\t1',
      '1/4/69\t113\tM-1\tL1\t1\t08:00\t12:00\t50\t\t',
      '',
    ].join('\r\n'));
    expect(screen.getByRole('heading', { name: '02/03/2026' })).toBeInTheDocument(); // jumps to the first pasted day
    expect(screen.getByLabelText('MAT งานที่ 1')).toHaveValue('M-1');
    expect(screen.getByLabelText('U-Line งานที่ 1')).toHaveValue('L1');
    expect(screen.getByLabelText('START งานที่ 1')).toHaveValue('08:00');
    fireEvent.click(screen.getByTitle('03/03/2026'));
    expect(screen.getByLabelText('หมายเหตุ งานที่ 1')).toHaveValue('ด่วน');
    expect(screen.getByLabelText('MAN OT งานที่ 1')).toHaveValue('1');
    expect(screen.getByText('งานของเดือนอื่น')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
    await screen.findByText(/บันทึกแล้ว Mar 2026 2 งาน · เพิ่มเข้าเดือนอื่น: Apr 2026 1 งาน/);
    const mar = store.get('prodMonth/2026-03') as { rows: ProdRow[] };
    expect(mar.rows.map((r) => [r.date, r.line, r.pcs, r.regSec, r.otSec, r.manOt])).toEqual([
      ['2026-03-02', 'L1', 1000, 28_800, 0, null], ['2026-03-03', 'L2', 300, 28_800, 7200, 1]]);
    expect((store.get('prodMonth/2026-04') as { rows: ProdRow[] }).rows).toHaveLength(1);
  });

  it('a new job copies U-Line and Man, starts when the last one finished, and asks MAN OT only for OT', async () => {
    const { db, store } = memDb();
    const repo = makeArtifactRepo(db) as Repo;
    await repo.saveProdSettings({ lines: [{ name: 'L1', baseHead: 1 }, { name: 'L2', baseHead: 1 }], hours: { ...DEFAULT_HOURS, amFrom: 450 } }); // hours changed after the job was saved
    await repo.saveProdMonth('2026-03', [job({ jobNo: 'OLD', date: '2026-03-02', man: '2', finish: '13:00' })]);
    wrap(repo, <EntryProd initialMonth="2026-03" />);
    expect(await screen.findByDisplayValue('OLD')).toBeInTheDocument(); // opens the last day with jobs
    fireEvent.click(screen.getByRole('button', { name: '+ เพิ่มงาน' }));
    expect(screen.getByLabelText('U-Line งานที่ 2')).toHaveValue('L1');
    expect(screen.getByLabelText('Man งานที่ 2')).toHaveValue('2');
    expect(screen.getByLabelText('START งานที่ 2')).toHaveValue('13:00');
    expect(screen.queryByLabelText('MAN OT งานที่ 2')).toBeNull(); // no OT, no MAN OT field
    fireEvent.change(screen.getByLabelText('MAT งานที่ 2'), { target: { value: 'M-9' } });
    fireEvent.change(screen.getByLabelText('FINISH งานที่ 2'), { target: { value: '18:00' } });
    expect(screen.getByLabelText('MAN OT งานที่ 2')).toHaveValue('2'); // starts equal to Man
    fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
    expect(await screen.findByText(/มี 1 งานที่ต้องแก้ก่อนบันทึก/)).toBeInTheDocument();
    expect(screen.getByText('ไม่มีจำนวนชิ้น')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Piece (Pcs) งานที่ 2'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('MAN OT งานที่ 2'), { target: { value: '1' } });
    // Another day: the first job starts at the start of the working day.
    fireEvent.click(screen.getByTitle('05/03/2026'));
    expect(screen.getByText('ยังไม่มีงาน')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '+ เพิ่มงาน' }));
    expect(screen.getByLabelText('START งานที่ 1')).toHaveValue('07:30');
    fireEvent.change(screen.getByLabelText('U-Line งานที่ 1'), { target: { value: 'L2' } });
    fireEvent.change(screen.getByLabelText('Man งานที่ 1'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('MAT งานที่ 1'), { target: { value: 'M-5' } });
    fireEvent.change(screen.getByLabelText('FINISH งานที่ 1'), { target: { value: '11:45' } });
    fireEvent.change(screen.getByLabelText('Piece (Pcs) งานที่ 1'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
    await screen.findByText(/บันทึกแล้ว Mar 2026 3 งาน/);
    const rows = (store.get('prodMonth/2026-03') as { rows: ProdRow[] }).rows;
    expect(rows[0]).toMatchObject({ jobNo: 'OLD', regSec: (705 - 480 + 35) * 60 }); // saved under the old hours, untouched
    expect(rows[1]).toMatchObject({ mat: 'M-9', start: '13:00', manOt: 1, regSec: 220 * 60, otSec: 3600 });
    expect(rows[2]).toMatchObject({ date: '2026-03-05', line: 'L2', start: '07:30', regSec: (705 - 450) * 60 });
  });
});

describe('Productivity report and settings', () => {
  const seeded = async () => {
    const { db } = memDb();
    const repo = makeArtifactRepo(db) as Repo;
    await repo.saveProdSettings({ lines: [{ name: 'L1', baseHead: 2 }, { name: 'L2', baseHead: 1 }], hours: DEFAULT_HOURS });
    await repo.saveProdMonth('2026-03', [job({ man: '2', pcs: '400', mat: 'M-1' }), job({ line: 'L2', man: '1', pcs: '90', mat: 'M-2' })]);
    return repo;
  };
  it('shows the menu to viewers, the tables of the year and the MAT search', async () => {
    const repo = await seeded();
    render(
      <AuthContext.Provider value={{ user: viewer, noRole: false, loading: false }}>
        <RepoContext.Provider value={repo}><MemoryRouter initialEntries={['/assembly/report/productivity?m=2026-03']}><AppRoutes /></MemoryRouter></RepoContext.Provider>
      </AuthContext.Provider>,
    );
    expect(await screen.findByText('ทุกไลน์ (Monthly Overview)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Productivity' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'ข้อมูล Productivity' })).toBeNull(); // viewers do not enter data
    // All lines in March: 490 pcs ÷ (3 base heads + 0 OT) ÷ 1 day.
    const overview = screen.getAllByRole('table')[0];
    const prodRow = within(overview).getByText('Productivity (pcs/head/day)').closest('tr')!;
    expect(prodRow).toHaveTextContent('163.3');
    expect(screen.getAllByText('L2').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('MAT'), { target: { value: 'M-2' } });
    expect(await screen.findByText('พบ 1 ไลน์ · 1 งาน')).toBeInTheDocument();
  });
  it('an empty year says so', async () => {
    const repo = await seeded();
    render(
      <AuthContext.Provider value={{ user: admin, noRole: false, loading: false }}>
        <RepoContext.Provider value={repo}><MemoryRouter initialEntries={['/assembly/report/productivity?y=2025']}><AppRoutes /></MemoryRouter></RepoContext.Provider>
      </AuthContext.Provider>,
    );
    expect(await screen.findByText(/ยังไม่มีข้อมูล Productivity ปี 2025/)).toBeInTheDocument();
  });
  it('admins edit U-Lines, Fixed Base Head and working hours', async () => {
    const { db, store } = memDb();
    const repo = makeArtifactRepo(db) as Repo;
    wrap(repo, <ProdSettingsSection />);
    expect(await screen.findByDisplayValue('SKIN PACK')).toBeInTheDocument(); // the workbook's 25 lines until saved
    fireEvent.change(screen.getByLabelText('Fixed Base Head SL1'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('OT เริ่มนับตั้งแต่'), { target: { value: '16:00' } });
    expect(screen.getByText(/เวลาต้องเรียงกัน/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'บันทึก' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('OT เริ่มนับตั้งแต่'), { target: { value: '17:30' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
    await screen.findByText('บันทึกแล้ว');
    const saved = store.get('settings/productivity') as { lines: { name: string; baseHead: number | null }[]; hours: typeof DEFAULT_HOURS };
    expect(saved.lines[0]).toEqual({ name: 'SL1', baseHead: 3 });
    expect(saved.lines.find((l) => l.name === 'SL8')!.baseHead).toBeNull();
    expect(saved.hours.otFrom).toBe(1050);
  });
});
