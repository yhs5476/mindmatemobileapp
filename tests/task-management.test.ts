import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alarmDue, managedTaskSections, visibleTasks } from '../src/utils/dates';
import type { Task } from '../src/mobile-types';

const now = new Date('2026-12-01T03:00:00Z'); // Seoul noon.
const task = (id: number, values: Partial<Task> = {}): Task => ({ task_id: id, title: 'Fixture',
  due_date: '2026-12-01', due_time: null, scheduled_at: null, time_precision: 'date',
  timezone: 'Asia/Seoul', status: 'pending', needs_clarification: false, revision: 1, ...values });

test('management retains overdue pending tasks without widening reminder eligibility', () => {
  const overdue = task(1, { due_date: '2026-11-30' });
  const upcoming = task(2, { due_date: '2026-12-02' });
  assert.deepEqual(managedTaskSections([overdue, upcoming], now), { upcoming: [upcoming], overdue: [overdue] });
  assert.deepEqual(visibleTasks([overdue, upcoming], now), [upcoming]);
  assert.equal(alarmDue(overdue, now), false);
  assert.equal(alarmDue(upcoming, now), true);
});

test('exact time moves to overdue at its boundary while date-only work stays through local day', () => {
  const timed = task(1, { due_time: '12:00', scheduled_at: '2026-12-01T03:00:00Z', time_precision: 'minute' });
  const dateOnly = task(2);
  assert.deepEqual(managedTaskSections([timed, dateOnly], new Date(+now - 1)).upcoming.map(t => t.task_id), [1, 2]);
  assert.deepEqual(managedTaskSections([timed, dateOnly], now).overdue, [timed]);
  assert.deepEqual(managedTaskSections([dateOnly], new Date('2026-12-01T14:59:59.999Z')).upcoming, [dateOnly]);
  assert.deepEqual(managedTaskSections([dateOnly], new Date('2026-12-01T15:00:00Z')).overdue, [dateOnly]);
});

test('upcoming order is nearest first and overdue history is separate without mutating input', () => {
  const rows = [task(1, { due_date: '2026-12-04' }), task(2, { due_date: '2026-11-28' }),
    task(3, { due_time: '18:00', scheduled_at: '2026-12-01T09:00:00Z', time_precision: 'minute' }),
    task(4, { due_time: '13:00', scheduled_at: '2026-12-01T04:00:00Z', time_precision: 'minute' }),
    task(5, { due_date: '2026-11-30' })];
  const before = structuredClone(rows);
  const result = managedTaskSections(rows, now);
  assert.deepEqual(result.upcoming.map(t => t.task_id), [4, 3, 1]);
  assert.deepEqual(result.overdue.map(t => t.task_id), [5, 2]);
  assert.deepEqual(rows, before);
});

test('completed, cancelled and expired work stays out of pending management; no date is invented', () => {
  const rows = [task(1, { status: 'completed' }), task(2, { status: 'cancelled' }),
    task(3, { status: 'expired' }), task(4, { due_date: null, needs_clarification: true })];
  assert.deepEqual(managedTaskSections(rows, now), { upcoming: [], overdue: [] });
  assert.equal(rows[3].due_date, null);
});
