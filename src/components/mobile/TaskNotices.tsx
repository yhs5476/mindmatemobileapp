import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { message, request, RequestError } from '../../api';
import type { TaskNotice, TaskNoticeFeed, TaskNoticeReceipt } from '../../../api/task-notices';

type Feed = { rows: TaskNotice[]; banners: TaskNotice[]; error: string; reload: () => void; update: (r: TaskNoticeReceipt) => void };
const Context = createContext<Feed>({ rows: [], banners: [], error: '', reload() {}, update() {} });
export const useTaskNotices = () => useContext(Context);
export function TaskNoticesProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [rows, setRows] = useState<TaskNotice[]>([]), [bannerIds, setBannerIds] = useState<string[]>([]), [error, setError] = useState('');
  const reload = useRef(() => {});
  useEffect(() => {
    setRows([]); setBannerIds([]); setError('');
    if (!enabled) { reload.current = () => {}; return; }
    const controller = new AbortController(); let busy = false;
    const poll = async () => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const data = await request<TaskNoticeFeed>('task-notices', { signal: controller.signal });
        if (!controller.signal.aborted) {
          setRows(data.items); setError('');
          setBannerIds(previous => data.items.filter(r => !r.dismissed_at && (!r.seen_at || previous.includes(r.notice_id))).map(r => r.notice_id));
        }
      } catch (e) { if (!controller.signal.aborted) setError(message(e)); }
      finally { busy = false; }
    };
    const visible = () => { void poll(); };
    reload.current = visible; visible();
    const timer = window.setInterval(visible, 5000);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('mindmate:tasks-changed', visible);
    return () => { controller.abort(); clearInterval(timer); reload.current = () => {}; document.removeEventListener('visibilitychange', visible); window.removeEventListener('mindmate:tasks-changed', visible); };
  }, [enabled]);
  return <Context.Provider value={{ rows, banners: rows.filter(r => bannerIds.includes(r.notice_id) && !r.dismissed_at).slice(0, 3), error,
    reload: () => reload.current(), update: receipt => setRows(previous => previous.map(r => r.notice_id === receipt.notice_id ? { ...r, ...receipt } : r)) }}>{children}</Context.Provider>;
}

function useDisplayedNotices(rows: TaskNotice[]) {
  const feed = useTaskNotices();
  const key = rows.filter(r => !r.seen_at && !r.dismissed_at).map(r => r.notice_id).join(',');
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      if (document.visibilityState !== 'visible') return;
      for (const id of key.split(',').filter(Boolean)) {
        try {
          const result = await request<TaskNoticeReceipt>('task-notices/' + id + '/seen', { method: 'POST', signal: controller.signal });
          if (!controller.signal.aborted) feed.update(result);
        } catch (e) { if (!controller.signal.aborted && e instanceof RequestError && e.status === 409) feed.reload(); }
      }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [key]);
}

function NoticeCard({ row, banner = false }: { row: TaskNotice; banner?: boolean }) {
  const feed = useTaskNotices();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const dismiss = async () => {
    if (busy) return; setBusy(true); setError('');
    try {
      const receipt = await request<TaskNoticeReceipt>('task-notices/' + row.notice_id + '/dismiss', { method: 'POST' });
      feed.update(receipt); feed.reload();
    } catch (e) { setError(message(e)); if (e instanceof RequestError && e.status === 409) feed.reload(); }
    finally { setBusy(false); }
  };
  return <article className={'card' + (banner ? ' delivery-banner' : '')} aria-label="모바일 일정 알림">
    {banner && <strong>모바일 일정 알림</strong>}<h3>{row.title}</h3>
    <p>{row.due_date}{row.due_time ? ' ' + row.due_time.slice(0, 5) : ' · 시간 미지정'}</p>
    <p className="small muted">로봇 전달 미확인 · 할 일 완료 여부는 별도</p>
    {row.dismissed_at ? <span className="pill">닫은 알림</span> : <button disabled={busy} onClick={() => void dismiss()}>{busy ? '처리 중…' : '알림 닫기'}</button>}
    {error && <p className="error" role="alert">{error}</p>}
  </article>;
}
export function TaskNoticeBanner() {
  const feed = useTaskNotices(); useDisplayedNotices(feed.banners);
  return <>{feed.banners.map(row => <NoticeCard key={row.notice_id} row={row} banner/>)}</>;
}
export function TaskNoticeList() {
  const feed = useTaskNotices(); useDisplayedNotices(feed.rows);
  return <section aria-label="모바일 일정 알림 목록"><h2>모바일 일정 알림</h2>
    <button onClick={feed.reload}>모바일 알림 새로고침</button>
    {feed.error && <p role="alert" className="error">{feed.error}</p>}
    {!feed.error && !feed.rows.length && <p className="muted">모바일 일정 알림 없음</p>}
    {feed.rows.map(row => <NoticeCard key={row.notice_id} row={row}/>)}</section>;
}
