import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react';
import { useRepo } from '../data/RepoContext';
import { checkRow, DEFAULT_PROD_SETTINGS, fmtTime, toDraft, type ProdDraft, type ProdRow, type ProdSettings } from '../calc/prod';
import { fmtDate, fmtMonth, fmtNum, MONTHS, todayIso } from '../ui/format';
import { useEnterMovesDown, useUnsavedGuard } from '../ui/entryKit';

/** The ten typed columns, in the same order as sheet "1_Data Entry" (so a block copied from Excel pastes straight in). */
const COLS: { key: keyof ProdDraft; label: string; width: number; num?: boolean; placeholder?: string }[] = [
  { key: 'date', label: 'DATE', width: 90, placeholder: 'วว/ดด/ปป' },
  { key: 'jobNo', label: 'JOB No.', width: 92 },
  { key: 'mat', label: 'MAT', width: 160 },
  { key: 'line', label: 'U-Line', width: 96 },
  { key: 'man', label: 'Man', width: 42, num: true },
  { key: 'start', label: 'START', width: 58, placeholder: '08:00' },
  { key: 'finish', label: 'FINISH', width: 58, placeholder: '16:40' },
  { key: 'pcs', label: 'Piece (Pcs)', width: 66, num: true },
  { key: 'note', label: 'หมายเหตุ', width: 90 },
  { key: 'manOt', label: 'MAN OT', width: 46, num: true },
];
const blank = (): ProdDraft => ({ date: '', jobNo: '', mat: '', line: '', man: '', start: '', finish: '', pcs: '', note: '', manOt: '' });
const isBlank = (d: ProdDraft) => COLS.every((c) => !d[c.key].trim());
const same = (a: ProdDraft, b: ProdDraft) => COLS.every((c) => a[c.key].trim() === b[c.key].trim());

/** A row on the page: what is typed, and the saved job it came from (its seconds are kept unless it changes). */
interface Item { key: number; draft: ProdDraft; saved?: ProdRow }
let seq = 0;
const item = (draft: ProdDraft, saved?: ProdRow): Item => ({ key: ++seq, draft, saved });

const hm = (sec: number) => `${Math.floor(sec / 3600)}:${String(Math.round((sec % 3600) / 60)).padStart(2, '0')}`;

/**
 * Production Productivity data entry: one month of jobs as a table laid out like the workbook's
 * sheet 1. Rows can be typed, or a block copied from Excel pasted into any cell (it fills from that
 * cell, like Excel, adding rows as needed). Jobs dated in another month are saved into that month.
 */
export function EntryProd({ initialMonth }: { initialMonth?: string }) {
  const repo = useRepo();
  const [month, setMonth] = useState(initialMonth ?? todayIso().slice(0, 7));
  const [settings, setSettings] = useState<ProdSettings>(DEFAULT_PROD_SETTINGS);
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [dirty, setDirty] = useState(false);
  const [recorded, setRecorded] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const page = useRef<HTMLElement>(null);
  useEnterMovesDown(page);
  useUnsavedGuard(dirty);
  const year = Number(month.slice(0, 4));

  useEffect(() => { repo.getProdSettings().then(setSettings).catch(() => {}); }, [repo]);
  useEffect(() => { repo.prodMonthsOf(year).then((ms) => setRecorded(new Set(ms))).catch(() => {}); }, [repo, year, status]);
  useEffect(() => {
    let live = true;
    setLoaded(false); setShowErrors(false);
    repo.getProdMonth(month).then((rows) => {
      if (!live) return;
      setItems([...rows.map((r) => item(toDraft(r), r)), item(blank())]);
      setLoaded(true); setDirty(false);
    }).catch(() => live && setStatus('โหลดข้อมูลไม่สำเร็จ ลองรีเฟรชหน้า'));
    return () => { live = false; };
  }, [repo, month]);

  const lineNames = useMemo(() => settings.lines.map((l) => l.name), [settings]);
  const checks = useMemo(() => items.map((it) => (isBlank(it.draft) ? null : checkRow(it.draft, lineNames, settings.hours))), [items, lineNames, settings]);
  const errors = checks.filter((c) => c && c.error).length;
  const filled = checks.filter(Boolean).length;
  const other = checks.filter((c) => c?.row && c.row.date.slice(0, 7) !== month).length;

  const shiftMonth = (n: number) => {
    const [y, m] = month.split('-').map(Number); const t = y * 12 + (m - 1) + n;
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
  };
  const go = (m: string) => { if (!m || m === month) return; if (dirty) setPending(m); else setMonth(m); };

  /** Keeps exactly one empty row at the end for the next job. */
  const withTail = (list: Item[]) => {
    const out = [...list];
    while (out.length > 1 && isBlank(out[out.length - 1].draft) && isBlank(out[out.length - 2].draft)) out.pop();
    if (!out.length || !isBlank(out[out.length - 1].draft)) out.push(item(blank()));
    return out;
  };
  const edit = (i: number, key: keyof ProdDraft, v: string) => {
    setItems((list) => withTail(list.map((it, j) => (j === i ? { ...it, draft: { ...it.draft, [key]: v } } : it))));
    setDirty(true); setStatus('');
  };
  const remove = (i: number) => { setItems((list) => withTail(list.filter((_, j) => j !== i))); setDirty(true); setStatus(''); };

  /** A block copied from Excel (tab-separated, one job per line) fills from the cell it is pasted into. */
  const paste = (e: ClipboardEvent<HTMLInputElement>, row: number, col: number) => {
    const text = e.clipboardData.getData('text/plain');
    if (!text.includes('\t') && !/\r?\n./.test(text)) return; // a single value: let the field take it
    e.preventDefault();
    const lines = text.replace(/\r/g, '').split('\n');
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    const grid = lines.map((l) => l.split('\t'));
    // A header row copied with the data is skipped.
    if (grid[0] && /date|job|u-line/i.test(grid[0].join(' ')) && !grid[0].some((c) => /\d{1,2}[/.-]\d{1,2}[/.-]\d{2}/.test(c))) grid.shift();
    setItems((list) => {
      const out = [...list];
      grid.forEach((cells, r) => {
        const at = row + r;
        while (out.length <= at) out.push(item(blank()));
        const draft = { ...out[at].draft };
        cells.forEach((v, c) => { const col2 = COLS[col + c]; if (col2) draft[col2.key] = v.trim(); });
        out[at] = { ...out[at], draft };
      });
      return withTail(out);
    });
    setDirty(true);
    setStatus(`วางข้อมูลแล้ว ${grid.length} แถว ตรวจช่องผลแล้วกดบันทึก`);
  };

  const save = async () => {
    if (errors) { setShowErrors(true); setStatus(`มี ${errors} แถวที่ต้องแก้ก่อนบันทึก (แถวสีแดง)`); return; }
    setBusy(true); setStatus('กำลังบันทึก…');
    try {
      // A job that was not changed keeps the seconds it was saved with (working hours may have changed since).
      const rows: ProdRow[] = items.flatMap((it, i) => {
        const c = checks[i];
        if (!c?.row) return [];
        return [it.saved && same(it.draft, toDraft(it.saved)) ? it.saved : c.row];
      });
      const byMonth = new Map<string, ProdRow[]>();
      for (const r of rows) { const m = r.date.slice(0, 7); byMonth.set(m, [...(byMonth.get(m) ?? []), r]); }
      await repo.saveProdMonth(month, byMonth.get(month) ?? []);
      const moved: string[] = [];
      for (const [m, rs] of byMonth) {
        if (m === month) continue;
        await repo.saveProdMonth(m, [...await repo.getProdMonth(m), ...rs]);
        moved.push(`${fmtMonth(m)} ${rs.length} แถว`);
      }
      const here = byMonth.get(month) ?? [];
      setItems([...here.map((r) => item(toDraft(r), r)), item(blank())]);
      setDirty(false); setShowErrors(false);
      setStatus(`บันทึกแล้ว ${fmtMonth(month)} ${here.length} งาน${moved.length ? ` · เพิ่มเข้าเดือนอื่น: ${moved.join(', ')}` : ''}`);
      if (pending) { setMonth(pending); setPending(null); }
    } catch {
      setStatus('บันทึกไม่สำเร็จ ลองอีกครั้ง (ต้องมีสิทธิ์กรอกข้อมูล Assembly)');
    } finally { setBusy(false); }
  };

  const h = settings.hours;
  return (
    <section ref={page}>
      <div className="page-head"><h1>ข้อมูล Productivity</h1>
        <span className="muted">{fmtMonth(month)} · {filled} งาน · เวลาปกติ {fmtTime(h.amFrom)}–{fmtTime(h.amTo)} และ {fmtTime(h.pmFrom)}–{fmtTime(h.pmTo)} · OT ตั้งแต่ {fmtTime(h.otFrom)}</span>
      </div>
      <div className="toolbar">
        <button type="button" className="secondary sm" aria-label="เดือนก่อนหน้า" onClick={() => go(shiftMonth(-1))}>‹</button>
        <input type="month" aria-label="เดือน" value={month} onChange={(e) => go(e.target.value)} />
        <button type="button" className="secondary sm" aria-label="เดือนถัดไป" onClick={() => go(shiftMonth(1))}>›</button>
        <div className="daystrip" aria-label={`เดือนในปี ${year}`}>
          {MONTHS.map((t, i) => {
            const m = `${year}-${String(i + 1).padStart(2, '0')}`;
            return <button key={m} type="button" style={{ minWidth: 44 }} className={recorded.has(m) ? 'has' : ''} aria-current={m === month ? 'date' : undefined} onClick={() => go(m)}>{t}</button>;
          })}
        </div>
        <span className="legend-dots"><span><i style={{ background: 'var(--good-soft)', border: '1px solid #9fdcbc' }} />มีข้อมูลแล้ว</span></span>
      </div>
      {pending && (
        <div className="toolbar" role="alert" style={{ background: 'var(--warn-soft)' }}>
          <span>ข้อมูล {fmtMonth(month)} ยังไม่ได้บันทึก</span>
          <button type="button" className="sm" disabled={busy || errors > 0} onClick={save}>บันทึกแล้วไป {fmtMonth(pending)}</button>
          <button type="button" className="secondary sm" onClick={() => { setDirty(false); setMonth(pending); setPending(null); }}>ไม่บันทึก</button>
          <button type="button" className="secondary sm" onClick={() => setPending(null)}>อยู่หน้านี้ต่อ</button>
        </div>
      )}
      <p className="hint prod-hint">
        วางจาก Excel ได้: เลือกคอลัมน์ DATE ถึง MAN OT ในชีต 1_Data Entry (หลายแถวได้) กด Ctrl+C แล้วคลิกช่อง DATE ของแถวว่างด้านล่าง กด Ctrl+V
        · งานที่มี OT ต้องกรอก MAN OT · งานที่วันที่อยู่เดือนอื่นจะถูกบันทึกเข้าเดือนนั้น
      </p>
      {!loaded ? <p className="empty">{status || 'กำลังโหลด…'}</p> : (
        <div className="tablewrap prod-entry">
          <table>
            <thead><tr>
              {COLS.map((c) => <th key={c.key} className={c.num ? 'num' : ''}>{c.label}</th>)}
              <th>ผล</th><th aria-label="จัดการแถว" />
            </tr></thead>
            <tbody>
              {items.map((it, i) => {
                const c = checks[i];
                const bad = !!c?.error && (showErrors || it.saved !== undefined || !!it.draft.date);
                const elsewhere = c?.row && c.row.date.slice(0, 7) !== month ? c.row.date.slice(0, 7) : null;
                return (
                  <tr key={it.key} className={bad ? 'row-bad' : ''}>
                    {COLS.map((col, j) => (
                      <td key={col.key}>
                        <input aria-label={`${col.label} แถว ${i + 1}`} style={{ width: col.width }} className={col.num ? '' : 'txt'} value={it.draft[col.key]}
                          placeholder={i === items.length - 1 ? col.placeholder : undefined}
                          inputMode={col.num ? 'numeric' : undefined} list={col.key === 'line' ? 'prod-lines' : undefined}
                          onChange={(e) => edit(i, col.key, e.target.value)} onPaste={(e) => paste(e, i, j)} />
                      </td>
                    ))}
                    <td className="prod-result">
                      {!c ? null : c.error ? <span className={bad ? 'neg' : 'muted'}>{c.error}</span> : (
                        <span className="met" title={`เวลาปกติ ${hm(c.row!.regSec)} ชม. · OT ${hm(c.row!.otSec)} ชม.`}>
                          OK <small className="muted">{hm(c.row!.regSec)}{c.row!.otSec > 0 ? ` + OT ${hm(c.row!.otSec)}` : ''}</small>
                          {elsewhere && <small className="warn-ink"> → {fmtMonth(elsewhere)}</small>}
                        </span>
                      )}
                    </td>
                    <td className="nowrap">
                      {c && <button type="button" className="danger xs" aria-label={`ลบแถว ${i + 1}`} title="ลบแถว" onClick={() => remove(i)}>×</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <datalist id="prod-lines">{lineNames.map((n) => <option key={n} value={n} />)}</datalist>
        </div>
      )}
      {loaded && <Totals checks={checks} month={month} />}
      <div className="actions savebar">
        <button type="button" onClick={save} disabled={busy || !loaded}>บันทึก</button>
        <span className="status" role="status">
          {status || (dirty ? 'ยังไม่ได้บันทึก' : '')}
          {errors > 0 && !status && <span className="neg"> · {errors} แถวต้องแก้</span>}
          {other > 0 && <span className="warn-ink"> · {other} แถวเป็นของเดือนอื่น</span>}
        </span>
      </div>
    </section>
  );
}

/** A one-line count under the table, so the person can compare with their Excel before saving. */
function Totals({ checks, month }: { checks: (ReturnType<typeof checkRow> | null)[]; month: string }) {
  const rows = checks.flatMap((c) => (c?.row && c.row.date.slice(0, 7) === month ? [c.row] : []));
  if (!rows.length) return null;
  const days = new Set(rows.map((r) => r.date)).size;
  const last = rows.map((r) => r.date).sort().pop()!;
  return (
    <p className="hint" style={{ marginTop: 8 }}>
      {fmtMonth(month)}: {rows.length} งาน · {days} วัน · ล่าสุด {fmtDate(last)} · รวม {fmtNum(rows.reduce((a, r) => a + r.pcs, 0), 0)} ชิ้น
    </p>
  );
}
