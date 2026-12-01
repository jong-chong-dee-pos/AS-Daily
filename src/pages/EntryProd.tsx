import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useRepo } from '../data/RepoContext';
import { ap } from '../areas';
import { monthFigures, type ProdTotal } from '../calc/prod';
import { fmtNum, MONTHS, todayIso } from '../ui/format';
import { parseNum } from './EntryDaily';
import { LEAVE_MSG, NumInput, useEnterMovesDown, useUnsavedGuard } from '../ui/entryKit';

const YEARS = Array.from({ length: 6 }, (_, i) => 2024 + i);
type Field = 'output' | 'days' | 'baseHead' | 'otHours';
const FIELDS: { key: Field; label: string; unit: string }[] = [
  { key: 'output', label: 'ยอดผลิตรวม', unit: 'ชิ้น' },
  { key: 'days', label: 'วันทำงาน', unit: 'วัน' },
  { key: 'baseHead', label: 'Base Head', unit: 'คน' },
  { key: 'otHours', label: 'OT รวม', unit: 'คน-ชั่วโมง' },
];
type Draft = Record<Field, string>;
const BLANK: Draft = { output: '', days: '', baseHead: '', otHours: '' };
const str = (v: number | undefined) => (v === undefined ? '' : String(v));
const toDraft = (t?: ProdTotal): Draft => (t ? { output: str(t.output), days: str(t.days), baseHead: str(t.baseHead), otHours: str(t.otHours) } : { ...BLANK });
const keyOf = (year: number, i: number) => `${year}-${String(i + 1).padStart(2, '0')}`;
const same = (a: Draft, b: Draft) => FIELDS.every((f) => a[f.key].replace(/,/g, '').trim() === b[f.key].replace(/,/g, '').trim());

/** What is wrong with one month's row ('' = fine, or the row is blank). */
export function rowError(d: Draft): string {
  const blank = FIELDS.filter((f) => !d[f.key].trim());
  if (blank.length === FIELDS.length) return '';
  if (blank.length) return `กรอกให้ครบ: ${blank.map((f) => f.label).join(', ')}`;
  const n = Object.fromEntries(FIELDS.map((f) => [f.key, parseNum(d[f.key])])) as Record<Field, number>;
  const notNum = FIELDS.filter((f) => Number.isNaN(n[f.key]));
  if (notNum.length) return `ต้องเป็นตัวเลขไม่ติดลบ: ${notNum.map((f) => f.label).join(', ')}`;
  if (!Number.isInteger(n.days) || n.days < 1 || n.days > 31) return 'วันทำงานต้องเป็นจำนวนเต็ม 1–31';
  if (n.baseHead <= 0) return 'Base Head ต้องมากกว่า 0';
  return '';
}

/**
 * Productivity entry: the department's four figures for each month of a year (sheet 3, Monthly Overview),
 * with what the system works out from them shown beside each month.
 */
export function EntryProd({ initialYear }: { initialYear?: number }) {
  const repo = useRepo();
  const [year, setYear] = useState(initialYear ?? Number(todayIso().slice(0, 4)));
  const [saved, setSaved] = useState<Draft[]>(() => MONTHS.map(() => ({ ...BLANK })));
  const [drafts, setDrafts] = useState<Draft[]>(() => MONTHS.map(() => ({ ...BLANK })));
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState('');
  const page = useRef<HTMLElement>(null);
  useEnterMovesDown(page);
  const changed = drafts.map((d, i) => !same(d, saved[i]));
  const dirty = changed.some(Boolean);
  useUnsavedGuard(dirty);

  useEffect(() => {
    let live = true;
    setBusy(true); setStatus('');
    repo.getProdTotals(`${year}-01`, `${year}-12`).then((ts) => {
      if (!live) return;
      const ds = MONTHS.map((_, i) => toDraft(ts.find((t) => t.month === keyOf(year, i))));
      setSaved(ds); setDrafts(ds.map((d) => ({ ...d }))); setBusy(false);
    }).catch(() => { if (live) { setStatus('โหลดข้อมูลไม่ได้ ลองรีเฟรชหน้า'); setBusy(false); } });
    return () => { live = false; };
  }, [repo, year]);

  const errors = drafts.map(rowError);
  const invalid = errors.some(Boolean);
  const edit = (i: number, k: Field, v: string) => { setDrafts((ds) => ds.map((d, j) => (j === i ? { ...d, [k]: v } : d))); setStatus(''); };
  const changeYear = (y: number) => { if (y === year) return; if (dirty && !window.confirm(LEAVE_MSG)) return; setYear(y); };

  const save = async () => {
    setBusy(true); setStatus('กำลังบันทึก…');
    try {
      const done: string[] = [];
      for (let i = 0; i < 12; i++) {
        if (!changed[i]) continue;
        const d = drafts[i], month = keyOf(year, i);
        if (FIELDS.every((f) => !d[f.key].trim())) await repo.deleteProdTotal(month);
        else await repo.saveProdTotal({ month, output: parseNum(d.output)!, days: parseNum(d.days)!, baseHead: parseNum(d.baseHead)!, otHours: parseNum(d.otHours)! });
        done.push(MONTHS[i]);
      }
      setSaved(drafts.map((d) => ({ ...d })));
      setStatus(`บันทึกแล้ว: ${done.join(', ')} ${year}`);
    } catch { setStatus('บันทึกไม่สำเร็จ ลองอีกครั้ง'); }
    finally { setBusy(false); }
  };

  return (
    <section ref={page}>
      <div className="page-head"><h1>ข้อมูล Productivity</h1><span className="muted">ภาพรวมแผนก กรอกเดือนละ 4 ช่อง ระบบคำนวณที่เหลือให้ (ตามชีต 3_Monthly Overview)</span></div>
      <div className="filterbar">
        <label>ปี <select aria-label="ปี" value={year} onChange={(e) => changeYear(Number(e.target.value))}>{YEARS.map((y) => <option key={y}>{y}</option>)}</select></label>
        <span className="hint">OT Eq. Head = ปัดขึ้น (OT รวม ÷ (8 × วันทำงาน)) · Man Power = Base Head + OT Eq. Head · Productivity = ยอดผลิต ÷ Man Power ÷ วันทำงาน</span>
        <div className="filterbar-actions"><Link to={ap(`/report/productivity?y=${year}`)}>ดูรายงาน ›</Link></div>
      </div>
      <div className="tablewrap prod-month-entry">
        <table>
          <thead>
            <tr>
              <th>เดือน</th>
              {FIELDS.map((f) => <th key={f.key} className="num">{f.label}<small>{f.unit}</small></th>)}
              <th className="num calc">OT Eq. Head<small>คน</small></th>
              <th className="num calc">Man Power<small>คน</small></th>
              <th className="num calc">Productivity<small>ชิ้น/คน/วัน</small></th>
              <th>สถานะ</th>
            </tr>
          </thead>
          <tbody>
            {drafts.map((d, i) => {
              const err = errors[i];
              const filled = FIELDS.some((f) => d[f.key].trim());
              const fig = filled && !err ? monthFigures({ output: parseNum(d.output)!, days: parseNum(d.days)!, baseHead: parseNum(d.baseHead)!, otHours: parseNum(d.otHours)! }) : null;
              return (
                <tr key={MONTHS[i]} className={err ? 'row-bad' : ''}>
                  <th scope="row">{MONTHS[i]} {year}</th>
                  {FIELDS.map((f) => (
                    <td key={f.key} className="num">
                      <NumInput aria-label={`${f.label} ${MONTHS[i]}`} inputMode={f.key === 'days' ? 'numeric' : 'decimal'} disabled={busy}
                        className={err && (Number.isNaN(parseNum(d[f.key])) || !d[f.key].trim()) ? 'invalid' : ''}
                        value={d[f.key]} onChange={(e) => edit(i, f.key, e.target.value)} />
                    </td>
                  ))}
                  <td className="num calc">{fig ? fmtNum(fig.otEqHead, 0) : ''}</td>
                  <td className="num calc">{fig ? fmtNum(fig.manPower, 0) : ''}</td>
                  <td className="num calc"><b>{fig ? fmtNum(fig.productivity, 1) : ''}</b></td>
                  <td className="prod-state">{err ? <span className="error-text">{err}</span>
                    : changed[i] ? <span className="warn-ink">{filled ? 'ยังไม่บันทึก' : 'จะลบเดือนนี้'}</span>
                      : filled ? <span className="muted">บันทึกแล้ว</span> : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="hint">ลบเดือนใด ให้ล้างทั้ง 4 ช่องของเดือนนั้นแล้วกดบันทึก · กด Enter เพื่อลงไปช่องเดือนถัดไป</p>
      <div className="actions savebar">
        <button type="button" disabled={busy || !dirty || invalid} onClick={save}>บันทึก</button>
        <span className="status" role="status">{invalid ? 'แก้ช่องที่เป็นสีแดงก่อนบันทึก' : status || (dirty ? 'มีการแก้ไขที่ยังไม่บันทึก' : '')}</span>
      </div>
    </section>
  );
}
