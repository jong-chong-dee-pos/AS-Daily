import { useState, type MouseEvent } from 'react';

/** Small download icon in a chart card's top-right corner: saves that one chart as a PNG. */
export function ChartDownload({ title }: { title: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const run = async (e: MouseEvent<HTMLButtonElement>) => {
    const fig = e.currentTarget.closest('figure');
    if (!fig) return;
    setBusy(true); setFailed(false);
    try {
      const { downloadChart } = await import('../export/chartImage');
      await downloadChart(fig, title);
    } catch { setFailed(true); } finally { setBusy(false); }
  };
  const label = failed ? 'ดาวน์โหลดไม่สำเร็จ ลองอีกครั้ง' : busy ? 'กำลังสร้างรูป…' : 'ดาวน์โหลดรูปกราฟ (PNG)';
  return (
    <button type="button" className={`chart-dl ${failed ? 'failed' : ''}`} data-html2canvas-ignore onClick={run} disabled={busy}
      aria-label={`${label}: ${title}`} title={label} data-testid="chart-dl">
      {busy
        ? <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" className="spin"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="2.4" strokeDasharray="34 50" strokeLinecap="round" /></svg>
        : <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14" /></svg>}
    </button>
  );
}
