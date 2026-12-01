import { useEffect, useRef, useState } from 'react';
import { useRepo } from '../data/RepoContext';
import { DEFAULT_HOURS, fmtTime, parseTime, totalBaseHead, type ProdHours, type ProdLine } from '../calc/prod';
import { fmtNum } from '../ui/format';
import { useEnterMovesDown, useUnsavedGuard } from '../ui/entryKit';

const HOURS: { key: keyof ProdHours; label: string }[] = [
  { key: 'amFrom', label: 'เช้า เริ่ม' }, { key: 'amTo', label: 'เช้า ถึง' },
  { key: 'pmFrom', label: 'บ่าย เริ่ม' }, { key: 'pmTo', label: 'บ่าย ถึง' },
  { key: 'otFrom', label: 'OT เริ่มนับตั้งแต่' },
];
type LineDraft = { name: string; baseHead: string };

/**
 * Settings › Productivity (admins): the U-Line list with each line's Fixed Base Head, and the
 * working hours. New hours apply to jobs saved from now on; saved jobs keep their seconds.
 */
export function ProdSettingsSection() {
  const repo = useRepo();
  const [lines, setLines] = useState<LineDraft[] | null>(null);
  const [hours, setHours] = useState<Record<keyof ProdHours, string> | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEnterMovesDown(box);
  useUnsavedGuard(dirty);
  useEffect(() => {
    repo.getProdSettings().then((s) => {
      setLines(s.lines.map((l) => ({ name: l.name, baseHead: l.baseHead === null ? '' : String(l.baseHead) })));
      setHours(Object.fromEntries(HOURS.map((h) => [h.key, fmtTime(s.hours[h.key])])) as Record<keyof ProdHours, string>);
    }).catch(() => setStatus('โหลดข้อมูลไม่ได้ ลองอีกครั้ง'));
  }, [repo]);
  if (!lines || !hours) return <p className="empty">{status || 'กำลังโหลด…'}</p>;

  const head = (s: string) => { const t = s.trim(); return t === '' ? null : /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN; };
  const lineErr = (l: LineDraft, i: number) => !l.name.trim() ? 'ใส่ชื่อไลน์'
    : lines.some((x, j) => j !== i && x.name.trim().toLowerCase() === l.name.trim().toLowerCase()) ? 'ชื่อซ้ำ'
      : Number.isNaN(head(l.baseHead)) ? 'ตัวเลขเท่านั้น' : '';
  const h = Object.fromEntries(HOURS.map((x) => [x.key, parseTime(hours[x.key])])) as Record<keyof ProdHours, number | null>;
  const hoursErr = HOURS.some((x) => h[x.key] === null) ? 'กรอกเวลาให้ครบ (เช่น 08:00)'
    : !(h.amFrom! < h.amTo! && h.amTo! <= h.pmFrom! && h.pmFrom! < h.pmTo! && h.pmTo! <= h.otFrom!) ? 'เวลาต้องเรียงกัน: เช้าเริ่ม < เช้าถึง ≤ บ่ายเริ่ม < บ่ายถึง ≤ OT' : '';
  const regMin = hoursErr ? null : (h.amTo! - h.amFrom!) + (h.pmTo! - h.pmFrom!);
  const invalid = lines.some((l, i) => lineErr(l, i)) || !!hoursErr;
  const parsed: ProdLine[] = lines.map((l) => ({ name: l.name.trim(), baseHead: head(l.baseHead) }));

  const setLine = (i: number, p: Partial<LineDraft>) => { setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l))); setDirty(true); setStatus(''); };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d; if (j < 0 || j >= lines.length) return;
    const next = [...lines]; [next[i], next[j]] = [next[j], next[i]]; setLines(next); setDirty(true);
  };
  const save = async () => {
    setBusy(true); setStatus('กำลังบันทึก…');
    try {
      await repo.saveProdSettings({ lines: parsed, hours: h as ProdHours });
      setDirty(false); setStatus('บันทึกแล้ว');
    } catch { setStatus('บันทึกไม่สำเร็จ ลองอีกครั้ง (ต้องเป็นผู้ดูแลระบบ)'); } finally { setBusy(false); }
  };

  return (
    <div ref={box} className="prod-settings">
      <div className="panel" style={{ maxWidth: 760 }}>
        <div className="panel-head"><h2>เวลาทำงาน</h2><span className="hint">ใช้คำนวณเวลาปกติและ OT ของแต่ละงาน · เปลี่ยนแล้วมีผลกับงานที่บันทึกหลังจากนี้ งานที่บันทึกไว้แล้วไม่เปลี่ยน</span></div>
        <div className="prod-hours">
          {HOURS.map((x) => (
            <label key={x.key}><span>{x.label}</span>
              <input type="time" aria-label={x.label} value={hours[x.key]} onChange={(e) => { setHours({ ...hours, [x.key]: e.target.value }); setDirty(true); setStatus(''); }} />
            </label>
          ))}
        </div>
        <p className={hoursErr ? 'error' : 'hint'} style={{ marginTop: 10 }}>
          {hoursErr || `เวลาปกติรวม ${fmtNum(regMin! / 60, 2)} ชม./วัน (Productivity คิดฐาน 8 ชม. = 28,800 วินาที เสมอ) · ค่าเดิมตาม Excel: ${fmtTime(DEFAULT_HOURS.amFrom)}–${fmtTime(DEFAULT_HOURS.amTo)}, ${fmtTime(DEFAULT_HOURS.pmFrom)}–${fmtTime(DEFAULT_HOURS.pmTo)}, OT ${fmtTime(DEFAULT_HOURS.otFrom)}`}
        </p>
      </div>
      <h2 className="section-title">U-Line และ Fixed Base Head <small>Base Head รวม {fmtNum(totalBaseHead(parsed.map((l) => ({ ...l, baseHead: Number.isNaN(l.baseHead) ? 0 : l.baseHead }))), 0)} คน (ใช้ในตารางทุกไลน์)</small></h2>
      <div className="tablewrap" style={{ maxWidth: 760 }}>
        <table>
          <thead><tr><th>ลำดับ</th><th>ชื่อ U-Line</th><th className="num">Fixed Base Head (คน)</th><th /></tr></thead>
          <tbody>
            {lines.map((l, i) => {
              const err = lineErr(l, i);
              return (
                <tr key={i}>
                  <td className="nowrap">
                    <button type="button" className="secondary xs" aria-label={`เลื่อน ${l.name} ขึ้น`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>{' '}
                    <button type="button" className="secondary xs" aria-label={`เลื่อน ${l.name} ลง`} disabled={i === lines.length - 1} onClick={() => move(i, 1)}>↓</button>
                  </td>
                  <td><input aria-label={`ชื่อ U-Line แถว ${i + 1}`} className={`mid${err && err !== 'ตัวเลขเท่านั้น' ? ' invalid' : ''}`} value={l.name} onChange={(e) => setLine(i, { name: e.target.value })} />
                    {err && <small className="neg"> {err}</small>}</td>
                  <td className="num"><input aria-label={`Fixed Base Head ${l.name}`} inputMode="decimal" placeholder="ว่าง"
                    className={err === 'ตัวเลขเท่านั้น' ? 'invalid' : ''} value={l.baseHead} onChange={(e) => setLine(i, { baseHead: e.target.value })} /></td>
                  <td className="actions-cell"><button type="button" className="danger xs" aria-label={`ลบ ${l.name}`} onClick={() => { setLines(lines.filter((_, j) => j !== i)); setDirty(true); }}>×</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="hint" style={{ marginTop: 8 }}>เปลี่ยนชื่อหรือลบไลน์ไม่ลบงานที่บันทึกไว้ งานของชื่อเดิมยังแสดงในรายงาน · ชื่อต้องตรงกับที่วางจาก Excel</p>
      <div className="actions savebar">
        <button type="button" className="secondary" onClick={() => { setLines([...lines, { name: '', baseHead: '' }]); setDirty(true); }}>เพิ่ม U-Line</button>
        <button type="button" onClick={save} disabled={busy || invalid}>บันทึก</button>
        <span className="status" role="status">{status || (dirty ? 'ยังไม่ได้บันทึก' : '')}</span>
      </div>
    </div>
  );
}
