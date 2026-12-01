import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react';
import { useRepo } from '../data/RepoContext';
import { checkRow, DEFAULT_PROD_SETTINGS, fmtTime, jobSeconds, parseDate, parseTime, toDraft, type ProdDraft, type ProdRow, type ProdSettings } from '../calc/prod';
import { fmtDate, fmtMonth, fmtNum, MONTHS, todayIso } from '../ui/format';
import { useEnterMovesDown, useUnsavedGuard } from '../ui/entryKit';

/** The columns of the workbook's sheet 1, in its order: a block copied from Excel pastes in this order. */
const SHEET_COLS: (keyof ProdDraft)[] = ['date', 'jobNo', 'mat', 'line', 'man', 'start', 'finish', 'pcs', 'note', 'manOt'];

const blank = (date: string): ProdDraft => ({ date, jobNo: '', mat: '', line: '', man: '', start: '', finish: '', pcs: '', note: '', manOt: '' });
/** A row with nothing of its own typed yet (U-Line, Man and start may be filled in for it) is not a job. */
const isEmpty = (d: ProdDraft) => !d.jobNo.trim() && !d.mat.trim() && !d.pcs.trim() && !d.finish.trim() && !d.note.trim();
const same = (a: ProdDraft, b: ProdDraft) => SHEET_COLS.every((k) => a[k].trim() === b[k].trim());

/** A row on the page: what is typed, and the saved job it came from (its seconds are kept unless it changes). */
interface Item { key: number; draft: ProdDraft; saved?: ProdRow }
let seq = 0;
const item = (draft: ProdDraft, saved?: ProdRow): Item => ({ key: ++seq, draft, saved });

const hm = (sec: number) => `${Math.floor(sec / 3600)}:${String(Math.round((sec % 3600) / 60)).padStart(2, '0')}`;
const isoOf = (s: string) => parseDate(s) ?? '';
const daysOf = (month: string) => {
  const n = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
};
/** Times every 5 minutes, 06:00 to 05:55 the next morning (a job may run past midnight). */
const TIMES = Array.from({ length: 288 }, (_, i) => fmtTime((360 + i * 5) % 1440));

/**
 * Production Productivity data entry, one day at a time: the day is picked from a strip (never typed),
 * U-Line and times are picked from lists, and a new job starts with the previous job's U-Line, Man and
 * its finish time as the start. MAN OT shows only for a job that runs into OT and starts equal to Man.
 * A block copied from Excel's sheet 1 (DATE … MAN OT) can still be pasted; each row goes to its own day.
 */
export function EntryProd({ initialMonth }: { initialMonth?: string }) {
  const repo = useRepo();
  const [month, setMonth] = useState(initialMonth ?? todayIso().slice(0, 7));
  const [day, setDay] = useState('');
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
  const days = useMemo(() => daysOf(month), [month]);

  useEffect(() => { repo.getProdSettings().then(setSettings).catch(() => {}); }, [repo]);
  useEffect(() => { repo.prodMonthsOf(year).then((ms) => setRecorded(new Set(ms))).catch(() => {}); }, [repo, year, status]);
  useEffect(() => {
    let live = true;
    setLoaded(false); setShowErrors(false);
    repo.getProdMonth(month).then((rows) => {
      if (!live) return;
      setItems(rows.map((r) => item(toDraft(r), r)));
      // Today when it is in this month, else the last day with jobs, else the 1st.
      const today = todayIso();
      setDay(today.startsWith(month) ? today : rows.map((r) => r.date).sort().pop() ?? `${month}-01`);
      setLoaded(true); setDirty(false);
    }).catch(() => live && setStatus('โหลดข้อมูลไม่สำเร็จ ลองรีเฟรชหน้า'));
    return () => { live = false; };
  }, [repo, month]);

  const lineNames = useMemo(() => settings.lines.map((l) => l.name), [settings]);
  const h = settings.hours;
  const checks = useMemo(() => items.map((it) => (isEmpty(it.draft) ? null : checkRow(it.draft, lineNames, h))), [items, lineNames, h]);
  const errorAt = items.map((_, i) => !!checks[i]?.error);
  const errors = errorAt.filter(Boolean).length;
  const jobDays = new Set(items.filter((_, i) => checks[i]).map((it) => isoOf(it.draft.date)));
  const badDays = new Set(items.filter((_, i) => errorAt[i]).map((it) => isoOf(it.draft.date)));
  const other = items.filter((it, i) => checks[i] && !isoOf(it.draft.date).startsWith(month)).length;
  const shown = items.map((it, i) => ({ it, i })).filter(({ it }) => isoOf(it.draft.date) === day);

  const shiftMonth = (n: number) => {
    const [y, m] = month.split('-').map(Number); const t = y * 12 + (m - 1) + n;
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
  };
  const go = (m: string) => { if (!m || m === month) return; if (dirty) setPending(m); else setMonth(m); };
  const touch = () => { setDirty(true); setStatus(''); };

  /** OT after the finish is picked: MAN OT starts equal to Man; no OT clears it. */
  const withOt = (d: ProdDraft): ProdDraft => {
    const s = parseTime(d.start), f = parseTime(d.finish);
    if (s === null || f === null || s === f) return d;
    const ot = jobSeconds(s, f, h).otSec > 0;
    if (ot && !d.manOt.trim()) return { ...d, manOt: d.man };
    if (!ot && d.manOt.trim()) return { ...d, manOt: '' };
    return d;
  };
  const edit = (i: number, key: keyof ProdDraft, v: string) => {
    setItems((list) => list.map((it, j) => {
      if (j !== i) return it;
      let draft = { ...it.draft, [key]: v };
      if (key === 'start' || key === 'finish') draft = withOt(draft);
      if (key === 'man' && it.draft.manOt === it.draft.man) draft.manOt = draft.manOt ? v : ''; // OT people follow Man until changed
      return { ...it, draft };
    }));
    touch();
  };
  const remove = (i: number) => { setItems((list) => list.filter((_, j) => j !== i)); touch(); };
  /** A new job on this day: same U-Line and Man as the job before it, starting when that one finished. */
  const addJob = () => {
    const prev = shown[shown.length - 1]?.it.draft;
    const start = prev?.finish && parseTime(prev.finish) !== null ? fmtTime(parseTime(prev.finish)!) : fmtTime(h.amFrom);
    const draft = { ...blank(fmtDate(day)), line: prev?.line ?? '', man: prev?.man ?? '', start };
    // New jobs go after this day's last job, so each day keeps its order (the first job sets the day's base head).
    const at = shown.length ? shown[shown.length - 1].i + 1 : items.findIndex((it) => isoOf(it.draft.date) > day);
    setItems((list) => { const out = [...list]; out.splice(at < 0 ? out.length : at, 0, item(draft)); return out; });
    touch();
    // Focus the new row's first field once it is on screen.
    setTimeout(() => page.current?.querySelector<HTMLInputElement>('tbody tr:last-child input')?.focus(), 0);
  };

  /** A block copied from Excel's sheet 1 (DATE … MAN OT, tab-separated): every row goes to its own day. */
  const paste = (e: ClipboardEvent<HTMLElement>) => {
    const text = e.clipboardData.getData('text/plain');
    if (!text.includes('\t')) return; // one value: let the field take it
    e.preventDefault();
    const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
    const grid = lines.map((l) => l.split('\t'));
    if (grid[0] && !parseDate(grid[0][0] ?? '') && /date|job|u-line/i.test(grid[0].join(' '))) grid.shift(); // header row
    let unread = 0;
    const added = grid.map((cells) => {
      const d = blank('');
      SHEET_COLS.forEach((k, c) => { d[k] = (cells[c] ?? '').trim(); });
      const iso = parseDate(d.date);
      d.date = fmtDate(iso ?? day); // a date that cannot be read goes to the day on screen, to be checked there
      if (!iso) unread++;
      return item(d);
    });
    setItems((list) => [...list, ...added]);
    const firstHere = added.map((a) => isoOf(a.draft.date)).find((x) => x.startsWith(month));
    if (firstHere) setDay(firstHere);
    touch();
    const per = new Map<string, number>();
    for (const a of added) { const k = isoOf(a.draft.date); per.set(k, (per.get(k) ?? 0) + 1); }
    setStatus(`วางจาก Excel ${added.length} งาน (${[...per].map(([k, n]) => `${fmtDate(k).slice(0, 5)}: ${n}`).join(', ')})${unread ? ` · ${unread} งานอ่านวันที่ไม่ได้ ใส่ไว้ที่วัน ${fmtDate(day)}` : ''} ตรวจแล้วกดบันทึก`);
  };

  const save = async () => {
    if (errors) {
      setShowErrors(true);
      const first = items.find((_, i) => errorAt[i]);
      const d = first && isoOf(first.draft.date);
      if (d && d.startsWith(month)) setDay(d);
      setStatus(`มี ${errors} งานที่ต้องแก้ก่อนบันทึก (วันที่ขึ้นสีแดงในแถบวันที่)`);
      return;
    }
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
      // Day by day, keeping each day's own order.
      const here = [...(byMonth.get(month) ?? [])].sort((a, b) => a.date.localeCompare(b.date));
      await repo.saveProdMonth(month, here);
      const moved: string[] = [];
      for (const [m, rs] of byMonth) {
        if (m === month) continue;
        await repo.saveProdMonth(m, [...await repo.getProdMonth(m), ...rs].sort((a, b) => a.date.localeCompare(b.date)));
        moved.push(`${fmtMonth(m)} ${rs.length} งาน`);
      }
      setItems(here.map((r) => item(toDraft(r), r)));
      setDirty(false); setShowErrors(false);
      setStatus(`บันทึกแล้ว ${fmtMonth(month)} ${here.length} งาน${moved.length ? ` · เพิ่มเข้าเดือนอื่น: ${moved.join(', ')}` : ''}`);
      if (pending) { setMonth(pending); setPending(null); }
    } catch {
      setStatus('บันทึกไม่สำเร็จ ลองอีกครั้ง (ต้องมีสิทธิ์กรอกข้อมูล Assembly)');
    } finally { setBusy(false); }
  };

  const dayRows = shown.flatMap(({ i }) => (checks[i]?.row ? [checks[i]!.row!] : []));
  const timeSelect = (i: number, key: 'start' | 'finish', label: string, v: string) => {
    const t = parseTime(v);
    const norm = t === null ? v : fmtTime(t);
    const opts = norm && !TIMES.includes(norm) ? [norm, ...TIMES] : TIMES;
    return (
      <select aria-label={`${label} งานที่ ${shown.findIndex((s) => s.i === i) + 1}`} value={norm} className="time" onChange={(e) => edit(i, key, e.target.value)}>
        <option value="">—</option>
        {opts.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  };

  return (
    <section ref={page} onPaste={paste}>
      <div className="page-head"><h1>ข้อมูล Productivity</h1>
        <span className="muted">เวลาปกติ {fmtTime(h.amFrom)}–{fmtTime(h.amTo)} และ {fmtTime(h.pmFrom)}–{fmtTime(h.pmTo)} · OT ตั้งแต่ {fmtTime(h.otFrom)}</span>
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
        <div className="daystrip" aria-label={`วันใน ${fmtMonth(month)}`}>
          {days.map((d) => (
            <button key={d} type="button" title={fmtDate(d)} aria-current={d === day ? 'date' : undefined}
              className={`${badDays.has(d) ? 'bad' : jobDays.has(d) ? 'has' : ''} ${new Date(`${d}T00:00:00Z`).getUTCDay() === 0 ? 'sun' : ''}`}
              onClick={() => setDay(d)}>{Number(d.slice(8))}</button>
          ))}
        </div>
        <span className="legend-dots">
          <span><i style={{ background: 'var(--good-soft)', border: '1px solid #9fdcbc' }} />มีงานแล้ว</span>
          <span><i style={{ background: 'var(--bad-soft)', border: '1px solid #f4b9ba' }} />มีงานต้องแก้</span>
        </span>
      </div>
      {pending && (
        <div className="toolbar" role="alert" style={{ background: 'var(--warn-soft)' }}>
          <span>ข้อมูล {fmtMonth(month)} ยังไม่ได้บันทึก</span>
          <button type="button" className="sm" disabled={busy || errors > 0} onClick={save}>บันทึกแล้วไป {fmtMonth(pending)}</button>
          <button type="button" className="secondary sm" onClick={() => { setDirty(false); setMonth(pending); setPending(null); }}>ไม่บันทึก</button>
          <button type="button" className="secondary sm" onClick={() => setPending(null)}>อยู่หน้านี้ต่อ</button>
        </div>
      )}
      {!loaded ? <p className="empty">{status || 'กำลังโหลด…'}</p> : (
        <div className="panel prod-day">
          <div className="panel-head">
            <h2>{fmtDate(day)}</h2>
            <span className="hint">{dayRows.length ? `${dayRows.length} งาน · ${fmtNum(dayRows.reduce((a, r) => a + r.pcs, 0), 0)} ชิ้น` : 'ยังไม่มีงาน'}</span>
            <span className="spacer" />
            <span className="hint">วางจาก Excel ได้: copy คอลัมน์ DATE ถึง MAN OT ในชีต 1 แล้วกด Ctrl+V ที่หน้านี้ งานจะเข้าวันของมันเอง</span>
          </div>
          <div className="tablewrap prod-entry">
            <table>
              <thead><tr>
                <th>U-Line</th><th>JOB No.</th><th>MAT</th><th className="num">Man</th><th>START</th><th>FINISH</th>
                <th className="num">Piece (Pcs)</th><th className="num">MAN OT</th><th>หมายเหตุ</th><th>ผล</th><th aria-label="ลบ" />
              </tr></thead>
              <tbody>
                {shown.map(({ it, i }, n) => {
                  const c = checks[i];
                  const bad = !!c?.error && (showErrors || !!it.draft.finish);
                  const s = parseTime(it.draft.start), f = parseTime(it.draft.finish);
                  const hasOt = s !== null && f !== null && s !== f && jobSeconds(s, f, h).otSec > 0;
                  const lbl = (x: string) => `${x} งานที่ ${n + 1}`;
                  return (
                    <tr key={it.key} className={bad ? 'row-bad' : ''}>
                      <td>
                        <select aria-label={lbl('U-Line')} value={lineNames.includes(it.draft.line) ? it.draft.line : it.draft.line ? `?${it.draft.line}` : ''}
                          onChange={(e) => edit(i, 'line', e.target.value.replace(/^\?/, ''))}>
                          <option value="">— เลือก —</option>
                          {it.draft.line && !lineNames.includes(it.draft.line) && <option value={`?${it.draft.line}`}>{it.draft.line} (ไม่อยู่ในรายชื่อ)</option>}
                          {lineNames.map((l) => <option key={l} value={l}>{l}</option>)}
                        </select>
                      </td>
                      <td><input aria-label={lbl('JOB No.')} className="txt" style={{ width: 104 }} value={it.draft.jobNo} onChange={(e) => edit(i, 'jobNo', e.target.value)} /></td>
                      <td><input aria-label={lbl('MAT')} className="txt" style={{ width: 170 }} value={it.draft.mat} onChange={(e) => edit(i, 'mat', e.target.value)} /></td>
                      <td><input aria-label={lbl('Man')} inputMode="numeric" style={{ width: 46 }} value={it.draft.man} onChange={(e) => edit(i, 'man', e.target.value)} /></td>
                      <td>{timeSelect(i, 'start', 'START', it.draft.start)}</td>
                      <td>{timeSelect(i, 'finish', 'FINISH', it.draft.finish)}</td>
                      <td><input aria-label={lbl('Piece (Pcs)')} inputMode="numeric" style={{ width: 72 }} value={it.draft.pcs} onChange={(e) => edit(i, 'pcs', e.target.value)} /></td>
                      <td>{hasOt || it.draft.manOt.trim()
                        ? <input aria-label={lbl('MAN OT')} inputMode="numeric" style={{ width: 50 }} value={it.draft.manOt} onChange={(e) => edit(i, 'manOt', e.target.value)} />
                        : <span className="muted" title={`ไม่มี OT (เลิกก่อน ${fmtTime(h.otFrom)})`}>—</span>}</td>
                      <td><input aria-label={lbl('หมายเหตุ')} className="txt" style={{ width: 110 }} value={it.draft.note} onChange={(e) => edit(i, 'note', e.target.value)} /></td>
                      <td className="prod-result">
                        {!c ? <span className="muted">กรอก MAT และจำนวนชิ้น</span> : c.error ? <span className={bad ? 'neg' : 'muted'}>{c.error}</span> : (
                          <span className="met">OK <small className="muted">{hm(c.row!.regSec)}{c.row!.otSec > 0 ? ` + OT ${hm(c.row!.otSec)}` : ''} ชม.</small></span>
                        )}
                      </td>
                      <td><button type="button" className="danger xs" aria-label={lbl('ลบ')} title="ลบงานนี้" onClick={() => remove(i)}>×</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="actions" style={{ marginTop: 10 }}>
            <button type="button" className="secondary" onClick={addJob}>+ เพิ่มงาน</button>
            <span className="hint">งานใหม่ใช้ U-Line และ Man เดียวกับงานก่อนหน้า และเริ่มตามเวลาเลิกของงานก่อนหน้า · MAN OT ขึ้นเฉพาะงานที่เลิกหลัง {fmtTime(h.otFrom)}</span>
          </div>
        </div>
      )}
      {loaded && other > 0 && (
        <div className="panel prod-day" style={{ marginTop: 14 }}>
          <div className="panel-head"><h2>งานของเดือนอื่น</h2><span className="hint">วางมาพร้อมกัน จะถูกบันทึกเข้าเดือนของตัวเองเมื่อกดบันทึก</span></div>
          <div className="tablewrap prod-entry"><table>
            <thead><tr><th>วันที่</th><th>U-Line</th><th>MAT</th><th className="num">Piece (Pcs)</th><th>ผล</th><th aria-label="ลบ" /></tr></thead>
            <tbody>
              {items.map((it, i) => ({ it, i })).filter(({ i }) => checks[i] && !isoOf(items[i].draft.date).startsWith(month)).map(({ it, i }) => (
                <tr key={it.key} className={errorAt[i] ? 'row-bad' : ''}>
                  <td>{it.draft.date}</td><td>{it.draft.line}</td><td>{it.draft.mat}</td><td className="num">{it.draft.pcs}</td>
                  <td className="prod-result">{errorAt[i] ? <span className="neg">{checks[i]!.error}</span> : <span className="met">OK</span>}</td>
                  <td><button type="button" className="danger xs" aria-label={`ลบงานเดือนอื่น ${it.draft.date} ${it.draft.mat}`} onClick={() => remove(i)}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      )}
      <div className="actions savebar">
        <button type="button" onClick={save} disabled={busy || !loaded}>บันทึก</button>
        <span className="status" role="status">
          {status || (dirty ? 'ยังไม่ได้บันทึก' : '')}
          {errors > 0 && !status && <span className="neg"> · {errors} งานต้องแก้</span>}
          {other > 0 && <span className="warn-ink"> · {other} งานเป็นของเดือนอื่น จะบันทึกเข้าเดือนนั้น</span>}
        </span>
      </div>
    </section>
  );
}
