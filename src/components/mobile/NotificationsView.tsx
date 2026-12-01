import { RefreshCw, Bell } from 'lucide-react';
import type { Capabilities } from '../../mobile-types';
import { alarmDue, taskWhen, visibleTasks } from '../../utils/dates';
import { ResourceState } from './Common';
import { useTasks } from './useTasks';
import { useDeliveries, useDisplayedReceipts, deliveryLabel } from './Deliveries';
import { TaskNoticeList } from './TaskNotices';

export function NotificationsView({ caps }: { caps: Capabilities }) {
  return <>{caps.deliveries ? <DeliveredNotifications/> : <UpcomingNotifications/>}{caps.taskNotices && <TaskNoticeList/>}</>;
}

function DeliveredNotifications() {
  const feed = useDeliveries();
  const rows = feed.rows.filter(r => r.status !== 'preparing');
  useDisplayedReceipts(rows);
  return <section><div className="section-heading"><h1>알림</h1><button className="icon-button" aria-label="알림 새로고침" onClick={feed.reload}><RefreshCw size={20}/></button></div>
    <h2>로봇 전달 기록</h2>
    {feed.error && <p role="alert" className="error">{feed.error}</p>}
    {!rows.length && <div className="card empty"><Bell size={30}/><p>로봇 전달 기록 없음</p></div>}
    {rows.map(r => <article className="card" key={r.delivery_id}><h3>{r.title}</h3><p>{deliveryLabel(r)}</p><small>{new Date(r.occurred_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</small></article>)}
  </section>;
}

function UpcomingNotifications() {
  const { resource, now } = useTasks();
  const rows = visibleTasks(resource.data ?? [], now).filter(t => alarmDue(t, now));
  return <section>
    <div className="section-heading"><h1>알림</h1><button className="icon-button" aria-label="알림 새로고침" onClick={resource.reload}><RefreshCw size={20}/></button></div>
    <ResourceState {...resource}/>
    {resource.data && !rows.length && <div className="card empty"><Bell size={30}/><p>예정 알림 없음</p></div>}
    {rows.map(t => <article key={t.task_id} className="card"><h3>{t.title}</h3><p>{taskWhen(t)}</p></article>)}
  </section>;
}
