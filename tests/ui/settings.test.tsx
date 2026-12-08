// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RepoContext } from '../../src/data/RepoContext';
import { AuthContext } from '../../src/auth/context';
import { ImportSection, LinesSection, SettersSection, SummarySection, UsersSection, WorkersSection } from '../../src/pages/Settings';
import { fakeRepo, L } from './fakeRepo';

describe('Settings lines', () => {
  it('saves only changed lines, with include and active flags', async () => {
    const repo = fakeRepo({ lines: [L('sl1', 'A'), L('sl2', 'A')] });
    render(<RepoContext.Provider value={repo}><LinesSection /></RepoContext.Provider>);
    await waitFor(() => screen.getByLabelText('ใช้งาน SL2'));
    fireEvent.click(screen.getByLabelText('ใช้งาน SL2'));
    fireEvent.click(screen.getByLabelText('นับเข้าค่ารวม SL2'));
    fireEvent.click(screen.getByRole('button', { name: /^บันทึก/ }));
    await waitFor(() => expect(repo.saveLine).toHaveBeenCalledTimes(1));
    expect(repo.saveLine).toHaveBeenCalledWith(expect.objectContaining({ id: 'sl2', active: false, includeInTotal: false }));
  });
  it('blocks saving a new line without code and setter', async () => {
    const repo = fakeRepo({ lines: [] });
    render(<RepoContext.Provider value={repo}><LinesSection /></RepoContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: '+ เพิ่ม U-Line' }));
    expect(screen.getByRole('alert')).toHaveTextContent('กรอกชื่อ U-Line และเลือก Setter ให้ครบ');
    expect(screen.getByRole('button', { name: /^บันทึก/ })).toBeDisabled();
  });
  it('deletes ticked lines on save', async () => {
    const repo = fakeRepo({ lines: [L('sl1', 'A'), L('sl2', 'A')] });
    render(<RepoContext.Provider value={repo}><LinesSection /></RepoContext.Provider>);
    await waitFor(() => screen.getByLabelText('ใช้งาน SL2'));
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'เลือกแถว' })[1]);
    fireEvent.click(screen.getByRole('button', { name: /ลบที่เลือก/ }));
    fireEvent.click(screen.getByRole('button', { name: /^บันทึก/ }));
    await waitFor(() => expect(repo.deleteLine).toHaveBeenCalledWith('sl2'));
    expect(repo.saveLine).not.toHaveBeenCalled();
  });
});

describe('Settings setters, workers, summaries', () => {
  it('moves a line to the setter who ticks it and renames setters on their lines', async () => {
    const repo = fakeRepo({ lines: [L('sl1', 'A'), L('sl2', 'B')], setters: [{ id: 's1', name: 'A', order: 1 }, { id: 's2', name: 'B', order: 2 }] });
    render(<RepoContext.Provider value={repo}><SettersSection /></RepoContext.Provider>);
    await waitFor(() => screen.getByLabelText('A ดูแล SL2'));
    fireEvent.click(screen.getByLabelText('A ดูแล SL2'));
    fireEvent.change(screen.getAllByLabelText('ชื่อ Setter')[0], { target: { value: 'A2' } });
    fireEvent.click(screen.getByRole('button', { name: /^บันทึก/ }));
    await waitFor(() => expect(repo.saveSetter).toHaveBeenCalledWith({ id: 's1', name: 'A2', order: 1 }));
    expect(repo.saveLine).toHaveBeenCalledWith(expect.objectContaining({ id: 'sl1', setter: 'A2' }));
    expect(repo.saveLine).toHaveBeenCalledWith(expect.objectContaining({ id: 'sl2', setter: 'A2' }));
  });
  it('assigns a worker to one U-Line, removing them from the old one', async () => {
    const repo = fakeRepo({ lines: [L('sl1', 'A', { defaultWorkerIds: ['w1'] }), L('sl2', 'A')], workers: [{ id: 'w1', name: 'สมชาย', active: true }] });
    render(<RepoContext.Provider value={repo}><WorkersSection /></RepoContext.Provider>);
    await waitFor(() => expect(screen.getByLabelText('U-Line ประจำ สมชาย')).toHaveValue('sl1'));
    fireEvent.change(screen.getByLabelText('U-Line ประจำ สมชาย'), { target: { value: 'sl2' } });
    fireEvent.click(screen.getByRole('button', { name: /^บันทึก/ }));
    await waitFor(() => expect(repo.saveLine).toHaveBeenCalledWith(expect.objectContaining({ id: 'sl2', defaultWorkerIds: ['w1'] })));
    expect(repo.saveLine).toHaveBeenCalledWith(expect.objectContaining({ id: 'sl1', defaultWorkerIds: [] }));
  });
  it('moves a summary to another month picked from the lists', async () => {
    const repo = fakeRepo({ summaries: [{ month: '2026-01', per: 120, lotSent: 10, lotOut: 1 }] });
    render(<RepoContext.Provider value={repo}><SummarySection /></RepoContext.Provider>);
    await waitFor(() => screen.getByLabelText('เดือน 2026-01'));
    fireEvent.change(screen.getByLabelText('เดือน 2026-01'), { target: { value: '03' } });
    fireEvent.click(screen.getByRole('button', { name: /^บันทึก/ }));
    await waitFor(() => expect(repo.saveSummary).toHaveBeenCalledWith({ month: '2026-03', per: 120, lotSent: 10, lotOut: 1, lotFg: null }));
    expect(repo.deleteSummary).toHaveBeenCalledWith('2026-01');
  });
});

describe('Settings users', () => {
  it('creates a viewer account with email and starting password', async () => {
    const repo = fakeRepo({});
    render(<RepoContext.Provider value={repo}><UsersSection /></RepoContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: '+ เพิ่มผู้ใช้' }));
    fireEvent.change(screen.getByLabelText('ชื่อผู้ใช้'), { target: { value: 'สมชาย' } });
    fireEvent.change(screen.getByLabelText('อีเมล'), { target: { value: 'som@x.com' } });
    fireEvent.change(screen.getByLabelText('รหัสผ่านเริ่มต้น'), { target: { value: '123' } });
    expect(screen.getByRole('alert')).toHaveTextContent('รหัสผ่านอย่างน้อย 6 ตัวอักษร');
    fireEvent.change(screen.getByLabelText('รหัสผ่านเริ่มต้น'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /^บันทึก/ }));
    await waitFor(() => expect(repo.createUser).toHaveBeenCalledWith(
      { name: 'สมชาย', email: 'som@x.com', role: 'viewer', areas: { assembly: 'view', partWarehouse: 'none', ncr: 'none' } }, '123456'));
  });
  it('shows today\'s access per work area, and saves a change with the matching role', async () => {
    const repo = fakeRepo({});
    repo.listUsers = vi.fn(async () => [
      { uid: 'a1', name: 'แอดมิน', email: 'a@x.com', role: 'admin' as const },
      { uid: 'v1', name: 'ผู้ดู', email: 'v@x.com', role: 'viewer' as const },
    ]);
    render(
      <AuthContext.Provider value={{ user: { uid: 'a1', name: 'แอดมิน', email: 'a@x.com', role: 'admin' }, noRole: false, loading: false }}>
        <RepoContext.Provider value={repo}><UsersSection /></RepoContext.Provider>
      </AuthContext.Provider>,
    );
    const asm = await screen.findByLabelText('สิทธิ์ Assembly ผู้ดู');
    expect(asm).toHaveValue('view'); // no per-area entry yet: follows the old role
    expect(screen.getByLabelText('สิทธิ์ Part Warehouse ผู้ดู')).toHaveValue('none');
    expect(screen.getByLabelText('สิทธิ์ NCR ผู้ดู')).toHaveValue('none'); // NCR WEB starts closed
    expect(screen.queryByLabelText('สิทธิ์ Assembly แอดมิน')).toBeNull(); // admins have every right
    fireEvent.change(asm, { target: { value: 'edit' } });
    fireEvent.change(screen.getByLabelText('สิทธิ์ NCR ผู้ดู'), { target: { value: 'edit' } });
    fireEvent.click(screen.getByRole('button', { name: /^บันทึก/ }));
    await waitFor(() => expect(repo.saveUser).toHaveBeenCalledWith(
      { uid: 'v1', name: 'ผู้ดู', email: 'v@x.com', role: 'editor', areas: { assembly: 'edit', partWarehouse: 'none', ncr: 'edit' } }));
  });
  it('an admin cannot take away their own admin right', async () => {
    const repo = fakeRepo({});
    repo.listUsers = vi.fn(async () => [{ uid: 'a1', name: 'แอดมิน', email: 'a@x.com', role: 'admin' as const }]);
    render(
      <AuthContext.Provider value={{ user: { uid: 'a1', name: 'แอดมิน', email: 'a@x.com', role: 'admin' }, noRole: false, loading: false }}>
        <RepoContext.Provider value={repo}><UsersSection /></RepoContext.Provider>
      </AuthContext.Provider>,
    );
    fireEvent.click(await screen.findByLabelText('ผู้ดูแลระบบ แอดมิน'));
    expect(screen.getByRole('alert')).toHaveTextContent('เอาสิทธิ์ผู้ดูแลระบบของตัวเองออกไม่ได้');
  });
});

describe('Settings users: passwords (admin)', () => {
  const setup = (pw: Record<string, string> = {}, repo = fakeRepo({})) => {
    repo.listUsers = vi.fn(async () => [{ uid: 'v1', name: 'ผู้ดู', email: 'v@x.com', role: 'viewer' as const }]);
    repo.listPasswords = vi.fn(async () => pw);
    render(
      <AuthContext.Provider value={{ user: { uid: 'a1', name: 'แอดมิน', email: 'a@x.com', role: 'admin' }, noRole: false, loading: false }}>
        <RepoContext.Provider value={repo}><UsersSection /></RepoContext.Provider>
      </AuthContext.Provider>,
    );
    return repo;
  };
  it('hides a recorded password until the admin presses show', async () => {
    setup({ v1: 'Abc12345' });
    const value = await screen.findByLabelText('รหัสผ่าน ผู้ดู');
    await waitFor(() => expect(value).toHaveTextContent('••••••••'));
    expect(screen.queryByText('Abc12345')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'แสดงรหัสผ่าน ผู้ดู' }));
    expect(value).toHaveTextContent('Abc12345');
    fireEvent.click(screen.getByRole('button', { name: 'ซ่อนรหัสผ่าน ผู้ดู' }));
    expect(value).toHaveTextContent('••••••••');
  });
  it('sets a new password using the recorded one, and shows it once', async () => {
    const repo = setup({ v1: 'old12345' });
    fireEvent.click(await screen.findByRole('button', { name: 'ตั้งรหัสใหม่ ผู้ดู' }));
    expect(screen.queryByLabelText('รหัสปัจจุบัน ผู้ดู')).toBeNull();
    const next = screen.getByLabelText('รหัสใหม่ ผู้ดู') as HTMLInputElement;
    expect(next.value).toMatch(/^[A-Za-z2-9]{8}$/); // suggested
    fireEvent.change(next, { target: { value: 'new12345' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกรหัส' }));
    await waitFor(() => expect(repo.setUserPassword).toHaveBeenCalledWith(expect.objectContaining({ uid: 'v1', email: 'v@x.com' }), 'old12345', 'new12345'));
    const dlg = await screen.findByRole('dialog');
    expect(dlg).toHaveTextContent('ดำเนินการเสร็จแล้ว');
    expect(dlg).toHaveTextContent('new12345');
    fireEvent.click(screen.getByRole('button', { name: 'ตกลง' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(repo.listPasswords).toHaveBeenCalledTimes(2); // reloaded
    expect(screen.getByRole('button', { name: /^บันทึก \(|^บันทึก$/ })).toBeDisabled(); // table itself unchanged
  });
  it('an account with no recorded password asks for its current password', async () => {
    const repo = setup({});
    expect(await screen.findByText('ยังไม่มีข้อมูล ให้ตั้งรหัสใหม่')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ตั้งรหัสใหม่ ผู้ดู' }));
    fireEvent.change(screen.getByLabelText('รหัสใหม่ ผู้ดู'), { target: { value: 'new12345' } });
    expect(screen.getByText('กรอกรหัสปัจจุบันของบัญชีนี้')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'บันทึกรหัส' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('รหัสปัจจุบัน ผู้ดู'), { target: { value: 'cur999' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกรหัส' }));
    await waitFor(() => expect(repo.setUserPassword).toHaveBeenCalledWith(expect.objectContaining({ uid: 'v1' }), 'cur999', 'new12345'));
  });
  it('rejects a new password shorter than 6', async () => {
    setup({ v1: 'old12345' });
    fireEvent.click(await screen.findByRole('button', { name: 'ตั้งรหัสใหม่ ผู้ดู' }));
    fireEvent.change(screen.getByLabelText('รหัสใหม่ ผู้ดู'), { target: { value: '123' } });
    expect(screen.getByText('รหัสใหม่อย่างน้อย 6 ตัวอักษร')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'บันทึกรหัส' })).toBeDisabled();
  });
  it('a wrong current password shows a Thai message', async () => {
    const repo = fakeRepo({});
    repo.setUserPassword = vi.fn(async () => { throw Object.assign(new Error('x'), { code: 'auth/invalid-credential' }); });
    setup({}, repo);
    fireEvent.click(await screen.findByRole('button', { name: 'ตั้งรหัสใหม่ ผู้ดู' }));
    fireEvent.change(screen.getByLabelText('รหัสปัจจุบัน ผู้ดู'), { target: { value: 'bad' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกรหัส' }));
    expect(await screen.findByText('รหัสปัจจุบันไม่ถูกต้อง')).toBeInTheDocument();
  });
  it('when the recorded password no longer works, asks for the current one', async () => {
    const repo = fakeRepo({});
    repo.setUserPassword = vi.fn(async () => { throw Object.assign(new Error('x'), { code: 'auth/wrong-password' }); });
    setup({ v1: 'stale123' }, repo);
    fireEvent.click(await screen.findByRole('button', { name: 'ตั้งรหัสใหม่ ผู้ดู' }));
    fireEvent.click(screen.getByRole('button', { name: 'บันทึกรหัส' }));
    expect(await screen.findByText(/รหัสที่บันทึกไว้ไม่ตรงกับรหัสจริงแล้ว/)).toBeInTheDocument();
    expect(screen.getByLabelText('รหัสปัจจุบัน ผู้ดู')).toBeInTheDocument();
  });
  it('can email the owner a reset link after confirming', async () => {
    const repo = setup({});
    fireEvent.click(await screen.findByRole('button', { name: 'ตั้งรหัสใหม่ ผู้ดู' }));
    fireEvent.click(screen.getByRole('button', { name: /ส่งอีเมลให้เจ้าของบัญชีตั้งรหัสเอง/ }));
    expect(repo.sendPasswordReset).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'ยืนยันส่ง' }));
    await waitFor(() => expect(repo.sendPasswordReset).toHaveBeenCalledWith('v@x.com'));
  });
});

describe('Settings users: save pop-up and delete', () => {
  const asAdmin = (repo: ReturnType<typeof fakeRepo>) => render(
    <AuthContext.Provider value={{ user: { uid: 'a1', name: 'แอดมิน', email: 'a@x.com', role: 'admin' }, noRole: false, loading: false }}>
      <RepoContext.Provider value={repo}><UsersSection /></RepoContext.Provider>
    </AuthContext.Provider>,
  );
  it('adding a user shows a "done" pop-up naming them', async () => {
    const repo = fakeRepo({});
    asAdmin(repo);
    fireEvent.click(screen.getByRole('button', { name: '+ เพิ่มผู้ใช้' }));
    fireEvent.change(screen.getByLabelText('ชื่อผู้ใช้'), { target: { value: 'สมชาย' } });
    fireEvent.change(screen.getByLabelText('อีเมล'), { target: { value: 'som@x.com' } });
    fireEvent.change(screen.getByLabelText('รหัสผ่านเริ่มต้น'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /^บันทึก/ }));
    const dlg = await screen.findByRole('dialog');
    expect(dlg).toHaveTextContent('ดำเนินการเสร็จแล้ว');
    expect(dlg).toHaveTextContent('เพิ่มผู้ใช้ สมชาย (som@x.com) แล้ว');
  });
  it('an email with a leftover sign-in account explains what to do, in the pop-up', async () => {
    const repo = fakeRepo({});
    repo.createUser = vi.fn(async () => { throw Object.assign(new Error('x'), { code: 'app/exists-other-password' }); });
    asAdmin(repo);
    fireEvent.click(screen.getByRole('button', { name: '+ เพิ่มผู้ใช้' }));
    fireEvent.change(screen.getByLabelText('ชื่อผู้ใช้'), { target: { value: 'สมชาย' } });
    fireEvent.change(screen.getByLabelText('อีเมล'), { target: { value: 'som@x.com' } });
    fireEvent.change(screen.getByLabelText('รหัสผ่านเริ่มต้น'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /^บันทึก/ }));
    const dlg = await screen.findByRole('dialog');
    expect(dlg).toHaveTextContent('ดำเนินการไม่สำเร็จ');
    expect(dlg).toHaveTextContent('ยังมีบัญชีล็อกอินเก่าค้างอยู่');
  });
  it('deleting says when the sign-in account could not be removed', async () => {
    const repo = fakeRepo({});
    repo.listUsers = vi.fn(async () => [{ uid: 'a1', name: 'แอดมิน', email: 'a@x.com', role: 'admin' as const }, { uid: 'v1', name: 'ผู้ดู', email: 'v@x.com', role: 'viewer' as const }]);
    repo.deleteUser = vi.fn(async () => false);
    asAdmin(repo);
    await screen.findByLabelText('สิทธิ์ Assembly ผู้ดู');
    fireEvent.click(screen.getAllByRole('button', { name: 'ลบ' })[1]);
    fireEvent.click(screen.getByRole('button', { name: /^บันทึก/ }));
    const dlg = await screen.findByRole('dialog');
    expect(repo.deleteUser).toHaveBeenCalledWith('v1');
    expect(dlg).toHaveTextContent('บัญชีล็อกอินของ v@x.com ยังอยู่ในระบบ');
  });
});

describe('Settings import', () => {
  it('reads an exported file and imports its documents', async () => {
    const repo = fakeRepo({});
    render(<RepoContext.Provider value={repo}><ImportSection /></RepoContext.Provider>);
    const docs = [{ path: 'lines/sl1', data: { name: 'SL1' } }, { path: 'lotMonth/2026-10', data: { days: {} } }, { path: 'users/x', data: { role: 'admin' } }];
    const file = new File([JSON.stringify(docs)], 'data.json', { type: 'application/json' });
    fireEvent.change(screen.getByLabelText('ไฟล์ข้อมูล'), { target: { files: [file] } });
    await waitFor(() => screen.getByText(/พบ 2 รายการ/));
    fireEvent.click(screen.getByRole('button', { name: 'นำเข้า' }));
    await waitFor(() => expect(repo.importDocs).toHaveBeenCalledWith(docs.slice(0, 2), expect.any(Function)));
  });
  it('accepts Part Warehouse documents and nothing else under areas/', async () => {
    render(<RepoContext.Provider value={fakeRepo({})}><ImportSection /></RepoContext.Provider>);
    const docs = [{ path: 'areas/partWarehouse/monthly/2026-01', data: { month: '2026-01' } }, { path: 'areas/partWarehouse/settings/targets', data: { per: 120 } },
      { path: 'areas/assembly/perMonth/2026-01', data: {} }, { path: 'areas/partWarehouse/x/y/z', data: {} }];
    fireEvent.change(screen.getByLabelText('ไฟล์ข้อมูล'), { target: { files: [new File([JSON.stringify(docs)], 'pw.json')] } });
    await waitFor(() => screen.getByText('พบ 2 รายการ: Part Warehouse รายเดือน 1, Part Warehouse ข้อมูลปีก่อนและเป้า 1'));
  });
  it('lists the monthly production figures a file holds', async () => {
    render(<RepoContext.Provider value={fakeRepo({})}><ImportSection /></RepoContext.Provider>);
    const docs = [{ path: 'opsMonthly/2026-01', data: { month: '2026-01' } }, { path: 'opsMonthly/2026-02', data: { month: '2026-02' } }];
    fireEvent.change(screen.getByLabelText('ไฟล์ข้อมูล'), { target: { files: [new File([JSON.stringify(docs)], 'ops.json')] } });
    await waitFor(() => screen.getByText('พบ 2 รายการ: ยอดผลิตและต้นทุนการผลิต (เดือน) 2'));
  });
});

describe('Settings workers keep reports correct', () => {
  const workers = [{ id: 'w19', name: 'นายสุชาติ อาจโยคะ', active: true }, { id: 'w21', name: 'นายณัฐวุฒิ เดชธรรม', active: true }];
  it('a worker who has past records is set to not in use instead of deleted', async () => {
    const repo = fakeRepo({ workers, refs: { w19: { count: 5, first: '2026-11-02', last: '2026-11-20' } } });
    render(<RepoContext.Provider value={repo}><WorkersSection /></RepoContext.Provider>);
    await waitFor(() => screen.getByLabelText('ใช้งาน นายณัฐวุฒิ เดชธรรม'));
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'เลือกแถว' })[0]);
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'เลือกแถว' })[1]);
    fireEvent.click(screen.getByRole('button', { name: /ลบที่เลือก/ }));
    fireEvent.click(screen.getByRole('button', { name: /^บันทึก/ }));
    await waitFor(() => expect(repo.deleteWorker).toHaveBeenCalledWith('w21'));
    expect(repo.deleteWorker).not.toHaveBeenCalledWith('w19');
    expect(repo.saveWorker).toHaveBeenCalledWith({ id: 'w19', name: 'นายสุชาติ อาจโยคะ', active: false });
    expect(await screen.findByText(/เปลี่ยนเป็น “ไม่ใช้งาน” แทนการลบ/)).toBeInTheDocument();
  });
  it('lists records of deleted workers and hands them to the chosen person', async () => {
    const repo = fakeRepo({ workers, refs: { w20: { count: 8, first: '2026-11-02', last: '2026-11-20' }, w19: { count: 3, first: '', last: '' } } });
    render(<RepoContext.Provider value={repo}><WorkersSection /></RepoContext.Provider>);
    await waitFor(() => screen.getByText('w20'));
    expect(screen.queryByText('w19')).toBeNull();
    fireEvent.change(screen.getByLabelText('เป็นของ w20'), { target: { value: 'w19' } });
    fireEvent.click(screen.getByRole('button', { name: 'แก้ข้อมูล' }));
    await waitFor(() => expect(repo.replaceWorker).toHaveBeenCalledWith('w20', 'w19'));
  });
});
