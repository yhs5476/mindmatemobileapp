import type { Task } from '../mobile-types';
export function dateInZone(value = new Date(), timezone?: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)?.value).join('-');
}
export function timestamp(value: string | null) {
  if (!value) return '아직 확인되지 않음';
  const date = new Date(value);
  return Number.isNaN(+date) ? '시각 확인 필요' : new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
export function taskExpired(task: Task, now = new Date()) {
  if (task.status === 'expired') return true;
  if (task.status !== 'pending') return false;
  if (task.scheduled_at) return Number.isFinite(Date.parse(task.scheduled_at)) && Date.parse(task.scheduled_at) <= +now;
  if (task.due_date) {
    try { return task.due_date < dateInZone(now, task.timezone); } catch { return false; }
  }
  return false;
}
export function taskWhen(task: Task) {
  return (task.due_date || '') + (task.due_time ? ' · ' + task.due_time.slice(0, 5) : '');
}
export function visibleTasks(tasks: Task[], now: Date) {
  // Raw relative quotes (e.g. "next week") need their original conversation date.
  // The current API cannot resolve ranges; never reinterpret old quotes as today.
  return tasks.filter(t => t.status === 'pending' && !!t.due_date && !taskExpired(t, now))
    .sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999') || (a.due_time || '99').localeCompare(b.due_time || '99') || a.task_id - b.task_id);
}
// Task management keeps overdue pending work. Reminder eligibility still uses
// visibleTasks/alarmDue and must not be widened with this management list.
export function managedTaskSections(tasks: Task[], now: Date) {
  const dated = tasks.filter(t => t.status === 'pending' && !!t.due_date);
  const order = (a: Task, b: Task) => (a.due_date || '').localeCompare(b.due_date || '') ||
    (a.due_time || '99').localeCompare(b.due_time || '99') || a.task_id - b.task_id;
  return {
    upcoming: dated.filter(t => !taskExpired(t, now)).sort(order),
    overdue: dated.filter(t => taskExpired(t, now)).sort((a, b) => order(b, a)),
  };
}
export function alarmDue(task: Task, now: Date) {
  if (task.status !== 'pending' || !task.due_date || taskExpired(task, now)) return false;
  if (task.scheduled_at) {
    const due = Date.parse(task.scheduled_at);
    return Number.isFinite(due) && due > +now && due - +now <= 48 * 60 * 60 * 1000;
  }
  // A known time without a valid timestamp must be resolved by the server.
  if (task.due_time) return false;
  try {
    const today = dateInZone(now, task.timezone);
    const days = (Date.parse(task.due_date) - Date.parse(today)) / 86400000;
    return days >= 0 && days <= 2;
  } catch { return false; }
}
// Find the next local calendar-day boundary, including timezone/DST changes.
export function tomorrowInZone(timezone: string, now = new Date()) {
  const today = dateInZone(now, timezone);
  let low = +now, high = low + 30 * 60 * 60 * 1000;
  while (high - low > 1000) {
    const mid = Math.floor((low + high) / 2);
    if (dateInZone(new Date(mid), timezone) === today) low = mid; else high = mid;
  }
  return new Date(Math.ceil(high / 1000) * 1000).toISOString();
}
