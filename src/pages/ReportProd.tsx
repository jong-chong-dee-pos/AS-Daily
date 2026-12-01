import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useRepo } from '../data/RepoContext';
import { useAuth } from '../auth/context';
import { ap, canEdit } from '../areas';
import { yearFigures, type ProdFigures, type ProdTotal, type ProdYear } from '../calc/prod';
import { fmtMonth, fmtNum, MONTHS, todayIso } from '../ui/format';
import { usePeriod } from '../ui/usePeriod';
import { ExcelChart, type Point } from '../ui/ExcelCharts';
import { ExportButtons } from '../ui/ExportButtons';
import { PAL } from '../ui/palette';
import { Icon } from '../ui/Layout';

const YEARS = Array.from({ length: 6 }, (_, i) => 2024 + i);
const SEC = 3_600;

/** The rows of sheet 3 (Monthly Overview), in its order; `sum` is the year total where one makes sense. */
const ROWS: { label: string; digits: number; of: (m: ProdFigures) => number | null; sum?: (s: NonNullable<ProdYear['sum']>) => number | null }[] = [
  { label: 'Production (pcs.)', digits: 0, of: (m) => m.output, sum: (s) => s.output },
  { label: 'Working time (person-seconds)', digits: 0, of: (m) => m.baseHead * 8 * SEC * m.days },
  { label: 'Base Head (monthly equivalent)', digits: 0, of: (m) => m.baseHead },
  { label: 'OT Working time (person-seconds)', digits: 0, of: (m) => m.otHours * SEC, sum: (s) => s.otHours * SEC },
  { label: 'OT Eq. Head (rounded up)', digits: 0, of: (m) => m.otEqHead },
  { label: 'Man Power (monthly equivalent)', digits: 0, of: (m) => m.manPower },
  { label: 'Productivity (pcs/head/day)', digits: 1, of: (m) => m.productivity, sum: (s) => s.productivity },
  { label: 'Actual working days', digits: 0, of: (m) => m.days, sum: (s) => s.days },
];
const PROD_ROW = 6;
/** Head counts and days: their AVG can fall between whole numbers. */
const HEADS = [2, 4, 5, 7];
/** Working time = Base Head × 28,800 s × days; its year total is the months added up. */
const WORK_ROW = 1;

/** Production Productivity of the whole department: Productivity by month and the sheet 3 table. */
export function ReportProd() {
  const repo = useRepo();
  const { user } = useAuth();
  const [period, setPeriod] = usePeriod();
  const [totals, setTotals] = useState<ProdTotal[] | null>(null);
  const [error, setError] = useState('');
  const year = period.kind === 'year' ? period.year : Number((period.kind === 'month' ? period.month : period.from).slice(0, 4));

  useEffect(() => {
    let live = true;
    setTotals(null); setError('');
    repo.getProdTotals(`${year}-01`, `${year}-12`)
      .then((t) => { if (live) setTotals(t); })
      .catch(() => live && setError('โหลดข้อมูลไม่สำเร็จ ลองรีเฟรชหน้า'));
    return () => { live = false; };
  }, [repo, year]);

  const fy = useMemo(() => (totals ? yearFigures(totals, year) : null), [totals, year]);
  const lastWithData = fy ? fy.months.map((m, i) => (m ? i : -1)).filter((i) => i >= 0).pop() : undefined;
  const month = period.kind === 'month' ? period.month
    : period.kind === 'range' ? period.from.slice(0, 7)
      : `${year}-${String((lastWithData ?? Number(todayIso().slice(5, 7)) - 1) + 1).padStart(2, '0')}`;
  const mi = Number(month.slice(5, 7)) - 1;
  const setYear = (y: number) => setPeriod({ kind: 'year', year: y });
  const setMonth = (m: number) => setPeriod({ kind: 'month', month: `${year}-${String(m + 1).padStart(2, '0')}` });

  const cur = fy?.months[mi] ?? null;
  const pts: Point[] = fy ? fy.months.map((m, i) => ({ name: MONTHS[i], prod: m?.productivity ?? null })) : [];
  // Only months with figures, then SUM and AVG (twelve empty columns would push them off a 1366 px screen).
  const shown = fy ? [...fy.months.map((m, i) => (m ? i : -1)).filter((i) => i >= 0), 12, 13] : [];
  const colName = (i: number) => (i < 12 ? MONTHS[i] : i === 12 ? 'SUM' : 'AVG');
  const value = (r: number, i: number): number | null => {
    if (!fy) return null;
    const row = ROWS[r];
    if (i < 12) { const m = fy.months[i]; return m ? row.of(m) : null; }
    if (i === 12) {
      if (!fy.sum) return null;
      if (r === WORK_ROW) return fy.months.reduce((a, m) => a + (m ? row.of(m) ?? 0 : 0), 0);
      return row.sum ? row.sum(fy.sum) : null;
    }
    return fy.avg ? row.of(fy.avg) : null;
  };
  const exportRows = fy ? [
    [`Production Productivity ${year} (Monthly Overview)`],
    ['AS', ...MONTHS, 'SUM', 'AVG'],
    ...ROWS.map((r, k) => [r.label, ...Array.from({ length: 14 }, (_, i) => value(k, i))]),
  ] : [];
  const hasData = !!fy?.sum;

  return (
    <section>
      <div className="page-head"><h1>Productivity</h1><span className="muted">ภาพรวมแผนก · ชิ้นต่อคนต่อวัน · คำนวณตามชีต 3_Monthly Overview</span></div>
      <div className="filterbar">
        <label>ปี <select aria-label="ปี" value={year} onChange={(e) => setYear(Number(e.target.value))}>{YEARS.map((y) => <option key={y}>{y}</option>)}</select></label>
        <label>เดือน <select aria-label="เดือน" value={mi} onChange={(e) => setMonth(Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}</select></label>
        <span className="hint">การ์ดแสดงเดือนที่เลือก · กราฟและตารางแสดงทั้งปี</span>
        <div className="filterbar-actions">
          {hasData && <ExportButtons name={`Productivity_${year}`} sheets={[{ name: 'Productivity', rows: exportRows }]} target="report-prod" />}
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {!totals && !error && <p className="empty">กำลังโหลด…</p>}
      {totals && !hasData && (
        <p className="empty">ยังไม่มีข้อมูล Productivity ปี {year}
          {canEdit(user, 'assembly') && <> · <Link to={ap(`/entry/productivity?y=${year}`)}>ไปหน้ากรอกข้อมูล</Link></>}</p>
      )}
      {fy && hasData && (
        <div id="report-prod">
          <div className="cards prod-cards">
            <Card label={`Productivity ${fmtMonth(month)}`} value={cur ? fmtNum(cur.productivity, 1) : '–'} sub={cur ? 'ชิ้น/คน/วัน' : 'เดือนนี้ยังไม่มีข้อมูล'} />
            <Card label="ยอดผลิต" value={cur ? fmtNum(cur.output, 0) : '–'} sub="ชิ้น" />
            <Card label="Man Power" value={cur ? fmtNum(cur.manPower, 0) : '–'} sub={cur ? `Base ${fmtNum(cur.baseHead, 0)} + OT ${fmtNum(cur.otEqHead, 0)} คน` : 'คน'} />
            <Card label="วันทำงาน" value={cur ? fmtNum(cur.days, 0) : '–'} sub="วัน" />
          </div>
          <div className="charts single">
            <ExcelChart title={`Productivity รายเดือน ${year}`} sub="ยอดผลิต ÷ Man Power ÷ วันทำงาน"
              data={pts} bars={[{ key: 'prod', name: 'Productivity (ชิ้น/คน/วัน)', color: PAL.actual, digits: 1 }]} height={320} />
          </div>
          <h2 className="section-title">Monthly Overview <small>Working time = Base Head × 28,800 วินาที × วันทำงาน · OT Working time = OT รวม (คน-ชั่วโมง) × 3,600</small></h2>
          <div className="tablewrap prod-table">
            <table>
              <thead><tr><th className="sticky-col">{year}</th>{shown.map((i) => <th key={i} className="num">{colName(i)}</th>)}</tr></thead>
              <tbody>
                {ROWS.map((r, k) => (
                  <tr key={r.label} className={k === PROD_ROW ? 'hl' : ''}>
                    <td className="sticky-col lbl">{r.label}</td>
                    {shown.map((i) => {
                      const v = value(k, i);
                      return <td key={i} className={`num${i === mi ? ' cur' : ''}${i >= 12 ? ' tot' : ''}`}>{v === null ? '' : fmtNum(v, i === 13 && HEADS.includes(k) ? 1 : r.digits)}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">SUM ของ Productivity = ยอดผลิตทั้งปี ÷ (Man Power × วันทำงาน ของแต่ละเดือนรวมกัน) · AVG = ค่าเฉลี่ยของเดือนที่มีข้อมูล</p>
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
