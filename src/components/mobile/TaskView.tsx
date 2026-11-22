import { useState } from 'react';
import { CalendarDays, RefreshCw } from 'lucide-react';
import { request, message } from '../../api';
import type { Capabilities, Task } from '../../mobile-types';
import { visibleTasks, taskWhen } from '../../utils/dates';
import { Modal, ResourceState } from './Common';
import { useTasks } from './useTasks';
import { useDeliveries } from './Deliveries';
export function TaskView({ caps }: { caps: Capabilities }) {
  const { resource, now } = useTasks();
  const [edit, setEdit] = useState<Task | null>(null);
  const [remove, setRemove] = useState<Task | null>(null);
  const deliveries = useDeliveries();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const rows = visibleTasks(resource.data ?? [], now);
  const save = async () => {
    if (!edit || busy) return;
    setBusy(true); setError('');
    try {
      await request('tasks/' + edit.task_id, { method: 'PATCH', body: { ...edit, due_time: edit.due_time?.slice(0, 5) || null } });
      setEdit(null); setNotice('저장 완료'); resource.reload();
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  const deleteTask = async () => {
    if (!remove || busy) return;
    setBusy(true); setError('');
    try {
      await request('tasks/' + remove.task_id, { method: 'DELETE', body: { confirm: true, revision: remove.revision } });
      setRemove(null); setNotice('삭제 완료'); resource.reload(); deliveries.reload();
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  return <section>
    <div className="section-heading"><h1>할 일</h1><button className="icon-button" aria-label="할 일 새로고침" onClick={resource.reload}><RefreshCw size={20}/></button></div>
    <ResourceState {...resource}/>
    {notice && <p role="status" className="success">{notice}</p>}
    {resource.data && !rows.length && <div className="card empty"><CalendarDays size={30}/><p>할 일이 없습니다.</p></div>}
    {rows.map(t => <article className="card" key={t.task_id}>
      <h3>{t.title}</h3><p>{taskWhen(t)}</p>
      {t.reminder_not_before && <p className="muted small">알림 시작: {new Date(t.reminder_not_before).toLocaleString('ko-KR', { timeZone: t.timezone })}</p>}
      {t.delete_after_delivery && <small>시험용 · PC 재생 완료와 앱 표시 확인 후 삭제</small>}
      <div className="row end">{caps.taskEdit && t.revision !== undefined && <button onClick={() => { setEdit(t); setError(''); }}>수정</button>}
      {caps.taskDelete && t.revision !== undefined && <button className="danger-text" onClick={() => { setRemove(t); setError(''); }}>삭제</button>}</div>
    </article>)}
    {edit && <Modal title="할 일 관리" close={() => setEdit(null)} busy={busy}>
      <label htmlFor="task-edit-title">할 일</label><textarea id="task-edit-title" rows={2} maxLength={500} value={edit.title} onChange={e => setEdit({ ...edit, title: e.target.value })}/>
      <label>날짜<input type="date" value={edit.due_date ?? ''} onChange={e => setEdit({ ...edit, due_date: e.target.value || null, due_time: e.target.value ? edit.due_time : null })}/></label>
      <label>시간 (선택)<input type="time" disabled={!edit.due_date} value={edit.due_time?.slice(0, 5) ?? ''} onChange={e => setEdit({ ...edit, due_time: e.target.value || null })}/></label>
      <p className="muted small">시간대: {edit.timezone}</p>
      <label>상태<select value={edit.status} onChange={e => setEdit({ ...edit, status: e.target.value as Task['status'] })}><option value="pending">예정</option><option value="completed">완료</option><option value="cancelled">취소</option></select></label>
      {error && <div role="alert" className="error"><p>{error}</p><button disabled={busy} onClick={() => { setEdit(null); resource.reload(); }}>닫고 새로고침</button></div>}
      <div className="row end"><button disabled={busy} onClick={() => setEdit(null)}>취소</button><button className="primary" disabled={busy || !edit.title.trim() || !edit.due_date} onClick={save}>{busy ? '저장 중…' : '저장'}</button></div>
    </Modal>}
    {remove && <Modal title="할 일 삭제" close={() => setRemove(null)} busy={busy}>
      <p>{remove.title}</p><p className="small muted">일정 삭제 · 대화 원문과 알림 기록 유지. 원문 재추출 시 재생성 가능.</p>
      {error && <div role="alert" className="error"><p>{error}</p><button disabled={busy} onClick={() => { setRemove(null); resource.reload(); }}>닫고 새로고침</button></div>}
      <div className="row end"><button disabled={busy} onClick={() => setRemove(null)}>취소</button><button className="danger" disabled={busy} onClick={deleteTask}>{busy ? '삭제 중…' : '삭제'}</button></div>
    </Modal>}
  </section>;
}
