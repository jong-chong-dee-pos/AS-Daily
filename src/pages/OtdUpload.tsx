import { useEffect, useState } from 'react';
import { useRepo } from '../data/RepoContext';
import { readOtdWorkbook, toOtdMonth } from '../import/otdExcel';
import { otdBand, otdWeekly } from '../calc/ops';
import type { OtdMonth } from '../types';
import { fmtMonth, fmtNum } from '../ui/format';

type Read = Awaited<ReturnType<typeof readOtdWorkbook>>;
const pct = (v: number | null) => (v === null ? '–' : `${fmtNum(v * 100, 0)}%`);
const two = (n: number) => String(n).padStart(2, '0');

/**
 * When a month's file was uploaded: `uploadedAt`, or for uploads saved before that field
 * existed, the document's last write (an ISO string, or a Firestore Timestamp).
 */
function uploadTime(m: OtdMonth & { updatedAt?: unknown }): Date | null {
  const v = m.uploadedAt ?? m.updatedAt;
  const d = typeof v === 'string' ? new Date(v)
    : v && typeof (v as { toDate?: unknown }).toDate === 'function' ? (v as { toDate(): Date }).toDate() : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}
/** dd/mm/yyyy HH:mm in local time, e.g. 30/11/2026 09:05 น. */
const fmtDateTime = (d: Date) =>
  `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())} น.`;

/**
 * Uploads the %OTD workbook: reads the "OTD FG81" sheet, shows what was found, and on
 * confirmation replaces only that month. Monthly %OTD history in the file fills months
 * that have nothing yet.
 */
export function OtdUpload() {
  const repo = useRepo();
  const [file, setFile] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [read, setRead] = useState<Read | null>(null);
  const [month, setMonth] = useState('');
  const [done, setDone] = useState('');
  const [existing, setExisting] = useState<OtdMonth | null>(null);
  const [uploads, setUploads] = useState<OtdMonth[] | null>(null);
  const [asking, setAsking] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!month) { setExisting(null); return; }
    repo.getOtdMonths(month, month).then(([m]) => setExisting(m ?? null)).catch(() => setExisting(null));
  }, [repo, month, done, version]);
  useEffect(() => {
    repo.getOtdMonths('0000-00', '9999-99')
      .then((ms) => setUploads(ms.filter((m) => m.source === 'upload').sort((a, b) => b.month.localeCompare(a.month))))
      .catch(() => setUploads([]));
  }, [repo, version]);

  const remove = async (m: string) => {
    setBusy(`กำลังลบ %OTD เดือน ${fmtMonth(m)}…`); setError(''); setDone('');
    try {
      await repo.deleteOtdMonth(m);
      setDone(`ลบไฟล์และ %OTD เดือน ${fmtMonth(m)} แล้ว`);
      setAsking(''); setVersion((v) => v + 1);
    } catch { setError('ลบไม่สำเร็จ ลองอีกครั้ง'); } finally { setBusy(''); }
  };

  const pick = (f: File | undefined) => {
    if (!f) return;
    setFile(f.name); setError(''); setRead(null); setDone(''); setBusy('กำลังอ่านไฟล์… (ไฟล์ใหญ่อาจใช้เวลาประมาณ 10–20 วินาที)');
    const fr = new FileReader();
    fr.onload = async () => {
      try {
        const r = await readOtdWorkbook(fr.result as ArrayBuffer);
        setRead(r); setMonth((r.updated ?? '').slice(0, 7));
      } catch (e) {
        setError(e instanceof Error && /[฀-๿]/.test(e.message) ? e.message : 'อ่านไฟล์ไม่ได้ ตรวจว่าเป็นไฟล์ .xlsx ที่มีชีต OTD FG81');
      } finally { setBusy(''); }
    };
    fr.onerror = () => { setError('อ่านไฟล์ไม่ได้'); setBusy(''); };
    fr.readAsArrayBuffer(f);
  };

  const rec = read && /^\d{4}-\d{2}$/.test(month) ? toOtdMonth(month, read) : null;
  const history = read && rec ? read.history.filter((h) => h.month < month) : [];
  const save = async () => {
    if (!rec) return;
    setBusy('กำลังบันทึก…'); setError('');
    try {
      const added = await repo.saveOtdUpload({ ...rec, fileName: file, uploadedAt: new Date().toISOString() }, history);
      setDone(`บันทึก %OTD เดือน ${fmtMonth(month)} แล้ว${added.length ? ` และเติม %OTD รายเดือนย้อนหลัง ${added.length} เดือนที่ยังไม่มีข้อมูล` : ''}`);
      setRead(null); setFile(''); setVersion((v) => v + 1);
    } catch { setError('บันทึกไม่สำเร็จ ลองอีกครั้ง'); } finally { setBusy(''); }
  };

  const groups = rec?.rows?.filter((r) => r.kind === 'group') ?? [];
  return (
    <div className="panel" style={{ maxWidth: 1100, marginTop: 28 }}>
      <div className="panel-head"><h2>%OTD FG 81</h2><span className="hint">อัปโหลดไฟล์ Plan Week (.xlsx) ระบบอ่านชีต OTD FG81 และทับเฉพาะเดือนนั้น</span></div>
      <label className="upload otd-upload">
        {file ? `ไฟล์: ${file}` : 'เลือกไฟล์ Excel'}
        <input type="file" accept=".xlsx" aria-label="ไฟล์ %OTD" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      {busy && <p className="hint" role="status">{busy}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {done && <p className="met" role="status">{done}</p>}
      {read && (
        <div className="otd-preview">
          <label>เดือนของข้อมูล <input type="month" aria-label="เดือนของ %OTD" value={month} onChange={(e) => setMonth(e.target.value)} />
            {read.updated && <span className="hint"> (ในไฟล์ Update: {read.updated})</span>}</label>
          {rec && (
            <>
              <p>
                %OTD ทั้งเดือน <b className={`otd-${otdBand(rec.pct)}`}>{pct(rec.pct)}</b>
                {' · '}W1–W4: {otdWeekly(rec).map(pct).join(' / ')}
                {' · '}{groups.length} กลุ่มสินค้า
              </p>
              {history.length > 0 && <p className="hint">ในไฟล์มี %OTD รายเดือนย้อนหลัง {history.length} เดือน จะเติมให้เฉพาะเดือนที่ยังไม่มีข้อมูล</p>}
              {existing?.source === 'upload' && <p className="hint">เดือน {fmtMonth(month)} มีข้อมูลอยู่แล้ว (Update {existing.updated ?? '–'}) จะถูกแทนที่ด้วยไฟล์นี้</p>}
              <div className="actions">
                <button type="button" onClick={save} disabled={!!busy}>บันทึก %OTD เดือน {fmtMonth(month)}</button>
                <button type="button" className="secondary" onClick={() => { setRead(null); setFile(''); }}>ยกเลิก</button>
              </div>
            </>
          )}
        </div>
      )}
      <div className="otd-files">
        <h3>ไฟล์ที่อัปโหลดแล้ว</h3>
        {uploads === null ? <p className="hint">กำลังโหลด…</p>
          : uploads.length === 0 ? <p className="hint">ยังไม่มีไฟล์ที่อัปโหลด</p>
          : (
            <div className="otd-scroll"><table className="otd-files-table">
              <thead><tr><th>เดือนของข้อมูล</th><th>ชื่อไฟล์</th><th>วันที่อัปโหลด</th><th>%OTD</th><th><span className="sr-only">ลบ</span></th></tr></thead>
              <tbody>
                {uploads.map((u) => {
                  const t = uploadTime(u);
                  return (
                    <tr key={u.month}>
                      <td>{fmtMonth(u.month)}</td>
                      <td className="otd-file-name">{u.fileName ?? <span className="hint">ไม่มีชื่อไฟล์ (อัปโหลดก่อนมีการเก็บชื่อ)</span>}</td>
                      <td>{t ? fmtDateTime(t) : '–'}</td>
                      <td className={`num otd-${otdBand(u.pct)}`}>{pct(u.pct)}</td>
                      <td className="actions-cell">
                        {asking === u.month ? (
                          <span className="otd-confirm" role="group" aria-label={`ยืนยันการลบ ${fmtMonth(u.month)}`}>
                            <span>ลบไฟล์นี้และ %OTD เดือนนี้ออกจากกราฟ?</span>
                            <button type="button" className="danger confirm sm" disabled={!!busy} onClick={() => remove(u.month)}>ยืนยันลบ</button>
                            <button type="button" className="secondary sm" onClick={() => setAsking('')}>ยกเลิก</button>
                          </span>
                        ) : (
                          <button type="button" className="danger sm" disabled={!!busy} aria-label={`ลบไฟล์ %OTD เดือน ${fmtMonth(u.month)}`}
                            onClick={() => { setAsking(u.month); setDone(''); }}>ลบ</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          )}
      </div>
    </div>
  );
}
