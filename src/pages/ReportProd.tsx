import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useRepo } from '../data/RepoContext';
import { useAuth } from '../auth/context';
import { ap, canEdit } from '../areas';
import {
  allYear, lineYear, matByLine, totalBaseHead, DEFAULT_PROD_SETTINGS,
  type AllMonth, type LineMonth, type ProdRow, type ProdSettings,
} from '../calc/prod';
import { fmtMonth, fmtNum, MONTHS, todayIso } from '../ui/format';
import { usePeriod } from '../ui/usePeriod';
import { ExcelChart, type Point } from '../ui/ExcelCharts';
import { JumpBar } from '../ui/JumpBar';
import { ExportButtons } from '../ui/ExportButtons';
import { PAL } from '../ui/palette';
import { Icon } from '../ui/Layout';

const YEARS = Array.from({ length: 6 }, (_, i) => 2024 + i);

/** The rows of a sheet 2 / sheet 3 block, with how each is written. */
type Key = keyof LineMonth & keyof AllMonth;
const ROWS: { key: Key; label: string; digits: number; allLabel?: string }[] = [
  { key: 'prod', label: 'Production (pcs.)', digits: 0 },
  { key: 'labor', label: 'Working time (person-seconds)', digits: 0 },
  { key: 'baseHead', label: 'Base Head (monthly equivalent)', digits: 2 },
  { key: 'otLabor', label: 'OT Working time (person-seconds)', digits: 0 },
  { key: 'otEqHead', label: 'OT Eq. Head (monthly equivalent)', digits: 2, allLabel: 'OT Eq. Head (rounded up)' },
  { key: 'manPower', label: 'Man Power (monthly equivalent)', digits: 2 },
  { key: 'productivity', label: 'Productivity (pcs/head/day)', digits: 1 },
  { key: 'days', label: 'Actual working days', digits: 0, allLabel: 'Actual working days (all U-Lines)' },
];
const cell = (v: number | null | undefined, digits: number) => (v === null || v === undefined ? '' : fmtNum(v, digits));

/**
 * Production Productivity report: overall Productivity by month, U-Lines compared in one month,
 * the workbook's sheet 3 (all U-Lines) and sheet 2 (each U-Line) tables, and the MAT search (sheet 4).
 */
export function ReportProd() {
  const repo = useRepo();
  const { user } = useAuth();
  const [period, setPeriod] = usePeriod();
  const [settings, setSettings] = useState<ProdSettings | null>(null);
  const [rows, setRows] = useState<ProdRow[] | null>(null);
  const [error, setError] = useState('');
  const year = period.kind === 'year' ? period.year : Number((period.kind === 'month' ? period.month : period.from).slice(0, 4));

  useEffect(() => {
    let live = true;
    setRows(null); setError('');
    Promise.all([repo.getProdSettings(), repo.getProdRows(`${year}-01`, `${year}-12`)])
      .then(([s, r]) => { if (live) { setSettings(s); setRows(r); } })
      .catch(() => live && setError('โหลดข้อมูลไม่สำเร็จ ลองรีเฟรชหน้า'));
    return () => { live = false; };
  }, [repo, year]);

  const lastWithData = rows?.length ? rows.map((r) => r.date).sort().pop()!.slice(0, 7) : null;
  const month = period.kind === 'month' ? period.month
    : period.kind === 'range' ? period.from.slice(0, 7)
      : lastWithData ?? `${year}-${todayIso().slice(5, 7)}`;
  const mi = Number(month.slice(5, 7)) - 1;
  const setYear = (y: number) => setPeriod({ kind: 'month', month: `${y}-${month.slice(5, 7)}` });
  const setMonth = (m: number) => setPeriod({ kind: 'month', month: `${year}-${String(m + 1).padStart(2, '0')}` });

  const s = settings ?? DEFAULT_PROD_SETTINGS;
  const order = useMemo(() => {
    const names = s.lines.map((l) => l.name);
    // Jobs on a U-Line that was later renamed or removed still show, after the listed ones.
    for (const r of rows ?? []) if (!names.includes(r.line)) names.push(r.line);
    return names;
  }, [s, rows]);
  const all = useMemo(() => (rows ? allYear(rows, totalBaseHead(s.lines)) : null), [rows, s]);
  const perLine = useMemo(() => (rows ? order.map((name) => ({
    name, y: lineYear(rows.filter((r) => r.line === name), s.lines.find((l) => l.name === name)?.baseHead ?? null),
  })).filter((l) => l.y.sum) : []), [rows, order, s]);

  const monthPts: Point[] = all ? all.months.map((m, i) => ({ name: MONTHS[i], prod: m?.productivity ?? null })) : [];
  const linePts: Point[] = perLine.map((l) => ({ name: l.name, prod: l.y.months[mi]?.productivity ?? null })).filter((p) => p.prod !== null);
  const cur = all?.months[mi] ?? null;

  const head = ['', 'AS', ...MONTHS, 'SUM', 'AVG'];
  // Tables show only months that have jobs (empty months would push SUM and AVG off a 1366 px screen).
  const shown = all ? [...all.months.map((m, i) => (m ? i : -1)).filter((i) => i >= 0), 12, 13] : [];
  const colName = (i: number) => (i < 12 ? MONTHS[i] : i === 12 ? 'SUM' : 'AVG');
  const vals = (m: (AllMonth | LineMonth | null)[], sum: AllMonth | LineMonth | null, avg: AllMonth | LineMonth | null, k: Key) =>
    [...m.map((x) => x?.[k] ?? null), sum?.[k] ?? null, avg?.[k] ?? null];
  const exportRows = all ? [
    [`Production Productivity ${year}`], head,
    ...ROWS.map((r, i) => [i === 0 ? 'ALL U-LINES' : '', r.allLabel ?? r.label, ...vals(all.months, all.sum, all.avg, r.key)]),
    [],
    ...perLine.flatMap((l) => ROWS.map((r, i) => [i === 0 ? l.name : '', r.label, ...vals(l.y.months, l.y.sum, l.y.avg, r.key)])),
  ] : [];

  return (
    <section>
      <div className="page-head"><h1>Productivity</h1><span className="muted">ชิ้นต่อคนต่อวัน (8 ชม. = 28,800 วินาที) · คำนวณตามไฟล์ Production_Productivity</span></div>
      <div className="filterbar">
        <label>ปี <select aria-label="ปี" value={year} onChange={(e) => setYear(Number(e.target.value))}>{YEARS.map((y) => <option key={y}>{y}</option>)}</select></label>
        <label>เดือน <select aria-label="เดือน" value={mi} onChange={(e) => setMonth(Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}</select></label>
        <span className="hint">ตารางแสดงทั้งปี · กราฟรายไลน์และการ์ดแสดงเดือนที่เลือก</span>
        <div className="filterbar-actions">
          {all && <ExportButtons name={`Productivity_${year}`} sheets={[{ name: 'Productivity', rows: exportRows }]} target="report-prod" />}
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {!rows && !error && <p className="empty">กำลังโหลด…</p>}
      {rows && !rows.length && (
        <p className="empty">ยังไม่มีข้อมูล Productivity ปี {year}
          {canEdit(user, 'assembly') && <> · <Link to={ap('/entry/productivity')}>ไปหน้ากรอกข้อมูล</Link></>}</p>
      )}
      {rows && rows.length > 0 && all && (
        <div id="report-prod">
          <JumpBar items={[
            { id: 'prod-month', label: 'รายเดือน' }, { id: 'prod-lines', label: 'รายไลน์' },
            { id: 'prod-all', label: 'ตารางทุกไลน์' }, { id: 'prod-each', label: 'ตารางแต่ละไลน์' }, { id: 'prod-mat', label: 'ค้นหา MAT' },
          ]} />
          <div className="cards prod-cards">
            <Card label={`Productivity ${fmtMonth(month)}`} value={fmtNum(cur?.productivity, 1)} sub="ชิ้น/คน/วัน · ทุกไลน์" />
            <Card label="ยอดผลิต" value={fmtNum(cur?.prod, 0)} sub="ชิ้น" />
            <Card label="Man Power" value={fmtNum(cur?.manPower, 0)} sub={cur ? `Base ${fmtNum(cur.baseHead, 0)} + OT ${fmtNum(cur.otEqHead, 0)} คน` : 'คน'} />
            <Card label="วันทำงาน" value={fmtNum(cur?.days, 0)} sub="วันที่มีงานผลิต" />
          </div>
          <div id="prod-month" className="charts single">
            <ExcelChart title={`Productivity ทุกไลน์ รายเดือน ${year}`} sub="ยอดผลิต ÷ Man Power ÷ วันทำงาน (ชีต 3_Monthly Overview)"
              data={monthPts} bars={[{ key: 'prod', name: 'Productivity (ชิ้น/คน/วัน)', color: PAL.actual, digits: 1 }]} height={320} />
          </div>
          <div id="prod-lines" className="charts single">
            {linePts.length ? (
              <ExcelChart title={`Productivity รายไลน์ ${fmtMonth(month)}`} sub="ยอดผลิต × 28,800 ÷ คน-วินาทีจริง (ปกติ + OT) (ชีต 2_Monthly U-Line)"
                data={linePts} bars={[{ key: 'prod', name: 'Productivity (ชิ้น/คน/วัน)', color: PAL.actual, digits: 1 }]} height={320} />
            ) : <p className="empty">{fmtMonth(month)} ไม่มีข้อมูล เลือกเดือนอื่นด้านบน</p>}
          </div>

          <h2 id="prod-all" className="section-title">ทุกไลน์ (Monthly Overview) <small>Base Head = Fixed Base Head รวม · OT Eq. Head ปัดขึ้น</small></h2>
          <div className="tablewrap prod-table">
            <table>
              <thead><tr><th className="sticky-col">{year}</th>{shown.map((i) => <th key={i} className="num">{colName(i)}</th>)}</tr></thead>
              <tbody>
                {ROWS.map((r) => (
                  <tr key={r.key} className={r.key === 'productivity' ? 'hl' : ''}>
                    <td className="sticky-col lbl">{r.allLabel ?? r.label}</td>
                    {shown.map((i) => <td key={i} className={`num${i === mi ? ' cur' : ''}${i >= 12 ? ' tot' : ''}`}>{cell(vals(all.months, all.sum, all.avg, r.key)[i], r.digits)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 id="prod-each" className="section-title">แต่ละไลน์ (Monthly U-Line) <small>แสดงเฉพาะไลน์และเดือนที่มีข้อมูลในปี {year} · SUM ของ Base Head = Fixed Base Head ของไลน์</small></h2>
          <div className="tablewrap prod-table">
            <table>
              <thead><tr><th>U-Line</th><th>AS</th>{shown.map((i) => <th key={i} className="num">{colName(i)}</th>)}</tr></thead>
              <tbody>
                {perLine.map((l) => ROWS.map((r, i) => (
                  <tr key={`${l.name}-${r.key}`} className={`${r.key === 'productivity' ? 'hl' : ''}${i === 0 ? ' block-start' : ''}`}>
                    {i === 0 && <th rowSpan={ROWS.length} className="line-name">{l.name}</th>}
                    <td className="lbl">{r.label}</td>
                    {shown.map((j) => <td key={j} className={`num${j === mi ? ' cur' : ''}${j >= 12 ? ' tot' : ''}`}>{cell(vals(l.y.months, l.y.sum, l.y.avg, r.key)[j], r.digits)}</td>)}
                  </tr>
                )))}
              </tbody>
            </table>
          </div>

          <MatSearch rows={rows} order={order} year={year} month={month} />
        </div>
      )}
    </section>
  );
}

function Card({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card c-per">
      <div className="card-head"><span className="card-icon"><Icon name="per" /></span><span className="label">{label}</span></div>
      <p className="value sm">{value}</p>
      <div className="target">{sub}</div>
    </div>
  );
}

/** Sheet 4: one MAT, its jobs per U-Line, in the whole year or one month. */
function MatSearch({ rows, order, year, month }: { rows: ProdRow[]; order: string[]; year: number; month: string }) {
  const [mat, setMat] = useState('');
  const [scope, setScope] = useState<'year' | 'month'>('year');
  const mats = useMemo(() => [...new Set(rows.map((r) => r.mat))].sort(), [rows]);
  const inScope = scope === 'year' ? rows : rows.filter((r) => r.date.startsWith(month));
  const found = mat.trim() ? matByLine(inScope, mat, order) : [];
  const tot = found.reduce((a, x) => ({ pcs: a.pcs + x.pcs, reg: a.reg + x.regSec, ot: a.ot + x.otSec, lab: a.lab + x.labor, otl: a.otl + x.otLabor, jobs: a.jobs + x.jobs }),
    { pcs: 0, reg: 0, ot: 0, lab: 0, otl: 0, jobs: 0 });
  const totDays = (tot.lab + tot.otl) / 28_800;
  return (
    <>
      <h2 id="prod-mat" className="section-title">ค้นหา MAT (MAT Productivity) <small>ชิ้น ÷ [(วินาทีปกติ × MAN + วินาที OT × MAN OT) ÷ 28,800]</small></h2>
      <div className="panel">
        <div className="toolbar prod-mat-bar">
          <label>MAT <input className="txt" style={{ width: 240, textAlign: 'left' }} list="prod-mats" value={mat} placeholder="พิมพ์หรือเลือก MAT" aria-label="MAT"
            onChange={(e) => setMat(e.target.value)} /></label>
          <datalist id="prod-mats">{mats.map((m) => <option key={m} value={m} />)}</datalist>
          <div className="seg" role="tablist" aria-label="ช่วงเวลา MAT">
            <button type="button" role="tab" aria-selected={scope === 'year'} onClick={() => setScope('year')}>ทั้งปี {year}</button>
            <button type="button" role="tab" aria-selected={scope === 'month'} onClick={() => setScope('month')}>{fmtMonth(month)}</button>
          </div>
          {mat.trim() && <span className="hint">{found.length ? `พบ ${found.length} ไลน์ · ${tot.jobs} งาน` : 'ไม่พบงานของ MAT นี้ในช่วงที่เลือก'}</span>}
        </div>
        {found.length > 0 && (
          <div className="tablewrap" style={{ boxShadow: 'none' }}>
            <table>
              <thead><tr>
                <th>U-Line</th><th className="num">Production (pcs)</th><th className="num">Regular time (s)</th><th className="num">OT time (s)</th>
                <th className="num">Regular labor (person-s)</th><th className="num">OT labor (person-s)</th><th className="num">Total labor (person-s)</th>
                <th className="num">Equivalent labor (person-days)</th><th className="num">Productivity (pcs/head/8h-day)</th>
              </tr></thead>
              <tbody>
                {found.map((x) => (
                  <tr key={x.line}>
                    <td>{x.line}</td><td className="num">{fmtNum(x.pcs, 0)}</td><td className="num">{fmtNum(x.regSec, 0)}</td><td className="num">{fmtNum(x.otSec, 0)}</td>
                    <td className="num">{fmtNum(x.labor, 0)}</td><td className="num">{fmtNum(x.otLabor, 0)}</td><td className="num">{fmtNum(x.total, 0)}</td>
                    <td className="num">{fmtNum(x.personDays, 2)}</td><td className="num"><b>{fmtNum(x.productivity, 1)}</b></td>
                  </tr>
                ))}
              </tbody>
              {found.length > 1 && (
                <tfoot><tr>
                  <td>รวม</td><td className="num">{fmtNum(tot.pcs, 0)}</td><td className="num">{fmtNum(tot.reg, 0)}</td><td className="num">{fmtNum(tot.ot, 0)}</td>
                  <td className="num">{fmtNum(tot.lab, 0)}</td><td className="num">{fmtNum(tot.otl, 0)}</td><td className="num">{fmtNum(tot.lab + tot.otl, 0)}</td>
                  <td className="num">{fmtNum(totDays, 2)}</td><td className="num">{fmtNum(totDays > 0 ? tot.pcs / totDays : null, 1)}</td>
                </tr></tfoot>
              )}
            </table>
          </div>
        )}
      </div>
    </>
  );
}
