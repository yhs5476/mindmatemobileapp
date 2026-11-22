import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { request, message } from '../../api';
import type { Delivery } from '../../mobile-types';

type Feed = { rows: Delivery[]; error: string; reload: () => void };
const Context = createContext<Feed>({ rows: [], error: '', reload: () => {} });
export const useDeliveries = () => useContext(Context);
export const deliveryLabel = (d: Delivery) => d.task_deleted_at ? '할 일 삭제됨 · 알림 기록 유지'
  : d.status === 'completed' ? 'PC 재생 완료' : d.status === 'playing' ? 'PC 알림 재생 중'
  : ({ preparing: '알림 준비 중', interrupted: '재생 중단 · 할 일 유지', failed: '재생 실패 · 할 일 유지',
       unknown: '재생 결과 확인 필요', expired: '기한 지남', deferred: '조건 변경 · 보류' }[d.status]);

export function DeliveriesProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [rows, setRows] = useState<Delivery[]>([]), [error, setError] = useState('');
  const reload = useRef(() => {});
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let busy = false;
    const poll = async () => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const data = await request<Delivery[]>('deliveries', { signal: controller.signal });
        if (!controller.signal.aborted) { setRows(data); setError(''); }
      } catch (e) { if (!controller.signal.aborted) setError(message(e)); }
      finally { busy = false; }
    };
    reload.current = () => { void poll(); };
    void poll();
    const timer = window.setInterval(poll, 3000);
    document.addEventListener('visibilitychange', reload.current);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', reload.current); };
  }, [enabled]);
  return <Context.Provider value={{ rows, error, reload: () => reload.current() }}>{children}</Context.Provider>;
}

// Receipt means rendered on a visible app, not that the person has read or completed the task.
export function useDisplayedReceipts(rows: Delivery[]) {
  const feed = useDeliveries();
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      if (document.visibilityState !== 'visible') return;
      for (const row of rows) {
        if (row.mobile_received_at || !['playing', 'completed'].includes(row.status)) continue;
        try {
          await request('deliveries/' + encodeURIComponent(row.delivery_id) + '/received', { method: 'POST', signal: controller.signal });
          if (!controller.signal.aborted) {
            window.dispatchEvent(new Event('mindmate:tasks-changed'));
            feed.reload();
          }
        } catch { /* Keep the task; the next feed poll retries the receipt. */ }
      }
    }, 150);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [rows]);
}

export function DeliveryBanner() {
  const feed = useDeliveries();
  const [dismissed, setDismissed] = useState<string[]>([]);
  const rows = feed.rows.filter(r => ['playing', 'completed'].includes(r.status) &&
    !dismissed.includes(r.delivery_id) && Date.now()-new Date(r.occurred_at).getTime() < 86400000).slice(0, 3);
  useDisplayedReceipts(rows);
  return <>{rows.map(row => <aside className="card delivery-banner" role="status" key={row.delivery_id}>
    <strong>MindMate 알림</strong><h3>{row.title}</h3><p>{deliveryLabel(row)}</p>
    <button onClick={() => setDismissed(v => [...v, row.delivery_id])}>배너 닫기</button>
  </aside>)}</>;
}
