// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RepoContext } from '../../src/data/RepoContext';
import { OtdUpload } from '../../src/pages/OtdUpload';
import { fakeRepo } from './fakeRepo';
import { otdWorkbook } from '../import/otdFixture';

describe('%OTD upload', () => {
  it('reads the file, shows the month and saves only after confirming', async () => {
    const repo = fakeRepo();
    render(<RepoContext.Provider value={repo}><OtdUpload /></RepoContext.Provider>);
    const file = new File([await otdWorkbook()], 'Plan Week NOV26.xlsx');
    fireEvent.change(screen.getByLabelText('ไฟล์ %OTD'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByLabelText('เดือนของ %OTD')).toHaveValue('2026-11'), { timeout: 10000 });
    expect(screen.getByText('63%')).toBeInTheDocument();
    expect(screen.getByText(/W1–W4: 95% \/ 95% \/ 80% \/ 30%/)).toBeInTheDocument();
    expect(repo.saveOtdUpload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /บันทึก %OTD เดือน/ }));
    await waitFor(() => expect(repo.saveOtdUpload).toHaveBeenCalled());
    const [rec, hist] = repo.saveOtdUpload.mock.calls[0];
    expect(rec).toMatchObject({ month: '2026-11', source: 'upload', updated: '2026-11-24', fileName: 'Plan Week NOV26.xlsx' });
    expect(Number.isNaN(Date.parse(rec.uploadedAt))).toBe(false);
    expect(hist.map((h: { month: string }) => h.month)).toEqual(['2024-12', '2025-12', '2026-01', '2026-02']);
    expect(await screen.findByText(/บันทึก %OTD เดือน .* แล้ว และเติม %OTD รายเดือนย้อนหลัง 4 เดือน/)).toBeInTheDocument();
  }, 20000);
  it('lists uploaded files with name and date, and deletes one only after confirming', async () => {
    const repo = fakeRepo({ otd: [
      { month: '2026-10', pct: 0.95, rows: [], source: 'upload', fileName: 'Plan Week OCT26.xlsx', uploadedAt: new Date(2026, 10, 2, 9, 5).toISOString() },
      { month: '2026-09', pct: 0.91, source: 'history' },
      { month: '2026-11', pct: 0.58, rows: [], source: 'upload', fileName: 'Plan Week NOV26.xlsx', uploadedAt: new Date(2026, 10, 30, 14, 30).toISOString() },
    ] });
    render(<RepoContext.Provider value={repo}><OtdUpload /></RepoContext.Provider>);
    const rows = await screen.findAllByRole('row');
    // header + two uploads (history-only months are not files), newest month first
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent('Nov 2026');
    expect(rows[1]).toHaveTextContent('Plan Week NOV26.xlsx');
    expect(rows[1]).toHaveTextContent('30/11/2026 14:30 น.');
    expect(rows[2]).toHaveTextContent('02/11/2026 09:05 น.');
    fireEvent.click(screen.getByRole('button', { name: 'ลบไฟล์ %OTD เดือน Oct 2026' }));
    expect(repo.deleteOtdMonth).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(repo.deleteOtdMonth).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'ลบไฟล์ %OTD เดือน Oct 2026' }));
    fireEvent.click(screen.getByRole('button', { name: 'ยืนยันลบ' }));
    await waitFor(() => expect(repo.deleteOtdMonth).toHaveBeenCalledWith('2026-10'));
    expect(await screen.findByText('ลบไฟล์และ %OTD เดือน Oct 2026 แล้ว')).toBeInTheDocument();
  });
  it('shows the save time for an older upload without a file name', async () => {
    const old = { month: '2026-08', pct: 0.8, rows: [], source: 'upload' as const, updatedAt: { toDate: () => new Date(2026, 7, 25, 8, 0) } };
    render(<RepoContext.Provider value={fakeRepo({ otd: [old] })}><OtdUpload /></RepoContext.Provider>);
    expect(await screen.findByText(/ไม่มีชื่อไฟล์/)).toBeInTheDocument();
    expect(screen.getByText('25/08/2026 08:00 น.')).toBeInTheDocument();
  });
  it('explains a file without the OTD sheet', async () => {
    render(<RepoContext.Provider value={fakeRepo()}><OtdUpload /></RepoContext.Provider>);
    fireEvent.change(screen.getByLabelText('ไฟล์ %OTD'), { target: { files: [new File(['not excel'], 'x.xlsx')] } });
    expect(await screen.findByRole('alert', {}, { timeout: 10000 })).toHaveTextContent(/อ่านไฟล์ไม่ได้|ไม่พบชีต/);
  }, 20000);
});
