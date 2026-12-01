import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApi } from '../api/index';
import { dateInZone, taskExpired, taskWhen, tomorrowInZone, alarmDue, visibleTasks } from '../src/utils/dates';
import type { Task } from '../src/mobile-types';

const schema = { paths: {
  '/users/{user_id}/profile': { get: {}, patch: {} },
  '/users/{user_id}/memory-pending/status': { get: {} },
  '/users/{user_id}/facts': { get: {} }, '/users/{user_id}/sessions': { get: {} },
  '/users/{user_id}/usage-sessions': { get: {} },
  '/users/{user_id}/facts/{memory_id}': { delete: {}, patch: {} },
  '/users/{user_id}/future-tasks': { get: { parameters: [
    { name: 'bucket', in: 'query', schema: { enum: ['all', 'pending_upcoming', 'pending_overdue'] } },
    { name: 'offset', in: 'query', schema: { type: 'integer' } },
  ] } }, '/users/{user_id}/future-tasks/{task_id}': { patch: {}, delete: {} },
  '/users/{user_id}/sessions/{session_id}/extract': { post: {} },
  '/users/{user_id}/device': { get: {}, delete: {} }, '/users/{user_id}/device/pair': { post: {} },
  '/users/{user_id}/proactive-settings': { get: {}, put: {} }, '/users/{user_id}/reminder-deliveries': { get: {} },
} };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

test('task management pages keep upcoming and overdue queries separate and account scoped', async () => harness(async ({ call, cookie, calls }) => {
  for (const bucket of ['pending_upcoming', 'pending_overdue']) {
    assert.equal((await call('tasks?bucket=' + bucket + '&limit=100&offset=100&user_id=b', 'GET', undefined, cookie)).status, 200);
    assert.equal(calls.at(-1)?.path, '/users/a/future-tasks?bucket=' + bucket + '&limit=100&offset=100');
  }
  assert.equal((await call('tasks', 'GET', undefined, cookie)).status, 200);
  assert.equal(calls.at(-1)?.path, '/users/a/future-tasks?limit=500');
}));
test('task pagination rejects invalid buckets, unbounded sizes, and malformed offsets', async () => harness(async ({ call, cookie, calls }) => {
  for (const query of ['bucket=all', 'bucket=pending_upcoming&limit=501', 'bucket=pending_overdue&offset=-1', 'bucket=pending_overdue&offset=1.5', 'bucket=pending_overdue&offset=1&offset=2']) {
    const before = calls.length;
    assert.equal((await call('tasks?' + query, 'GET', undefined, cookie)).status, 400);
    assert.equal(calls.length, before);
  }
}));
test('old server without bucket parameters cannot silently misclassify task pages', async () => harness(async ({ call, cookie, calls }) => {
  const response = await call('tasks?bucket=pending_overdue&offset=0', 'GET', undefined, cookie);
  assert.equal(response.status, 501);
  assert.equal(calls.some(c => c.path.includes('future-tasks?bucket')), false);
  assert.equal((await call('tasks', 'GET', undefined, cookie)).status, 200);
  assert.equal(calls.at(-1)?.path, '/users/a/future-tasks?limit=500');
}, { oldTaskPages: true }));

test('delivery receipt uses cookie identity and never accepts a task delete instruction', async () => harness(async ({ call, calls, cookie }) => {
  const result = await call('deliveries/test-delivery/received', 'POST', { userId: 'b', task_id: 999 }, cookie);
  assert.equal(result.status, 200);
  assert.equal(calls.at(-1)?.path, '/users/a/reminder-deliveries/test-delivery/received');
  assert.equal(calls.at(-1)?.key, 'mk_test_a');
  assert.equal(calls.at(-1)?.body, undefined);
  assert.equal((await call('deliveries/test-delivery/received', 'POST')).status, 401);
}, { contract: true }));
async function harness(run: (h: { call: (path: string, method?: string, body?: unknown, cookie?: string, headers?: Record<string,string>) => Promise<Response>; calls: { path: string; method: string; key: string | null; body: any }[]; cookie: string }) => Promise<void>, overrides: { fail?: string; contract?: boolean; schemaFail?: boolean; maliciousProfile?: boolean; editMissing?: boolean; prototype?: boolean; oldTaskPages?: boolean } = {}) {
  const calls: { path: string; method: string; key: string | null; body: any }[] = [];
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input)); const method = init?.method ?? 'GET'; const key = new Headers(init?.headers).get('X-API-Key');
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path: url.pathname + url.search, method, key, body });
    if (url.pathname === '/openapi.json') {
      if (overrides.schemaFail) throw new Error('network');
      const copy = structuredClone(schema);
      if (overrides.oldTaskPages) copy.paths['/users/{user_id}/future-tasks'].get.parameters = [];
      if (overrides.editMissing) delete (copy.paths['/users/{user_id}/facts/{memory_id}'] as any).patch;
      return json(copy);
    }
    const uid = url.pathname.split('/')[2];
    if (key !== 'mk_test_' + uid) return json({ detail: 'PRIVATE ERROR SHOULD NOT LEAK' }, 401);
    if (overrides.fail === method + ' ' + url.pathname) return json({ detail: 'mk_private_key_upstream_stack' }, 500);
    if (url.pathname === '/users/' + uid) return json({ user_id: overrides.maliciousProfile ? 'wrong' : uid, user_name: uid, api_key: 'must-not-be-returned' });
    if (url.pathname.endsWith('/profile')) {
      if (method === 'PATCH' && body.expected_version !== 'a'.repeat(64)) return json({}, 409);
      return json({user_id: uid, user_name: body?.user_name ?? uid, robot_name: body?.robot_name ?? null,
        persona: body?.persona ?? null, version: 'a'.repeat(64), private_field: true});
    }
    if (url.pathname.endsWith('/memory-pending/status')) return json({ pending_count: 6, batch_size: 5, private_field: true });
    if (method === 'GET' && url.pathname.endsWith('/facts')) return json([{ memory_id: 1, user_id: uid, content: 'fixture ' + uid }]);
    if (method === 'GET' && url.pathname.endsWith('/sessions')) return json([]);
    if (method === 'GET' && url.pathname.endsWith('/usage-sessions')) return json({ items: [{ usage_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', user_id: uid, started_at: '2026-11-22T00:00:00Z', duration_seconds: 65, status: 'completed' }], next_cursor: null });
    if (method === 'GET' && url.pathname.endsWith('/future-tasks')) return json([]);
    if (url.pathname.endsWith('/facts/404')) return json({ detail: 'not found' }, 404);
    if (url.pathname.endsWith('/future-tasks/409')) return json({ detail: 'revision mismatch' }, 409);
    return json(body ?? { deleted: true });
  };
  const app = createApi({ baseUrl: 'http://upstream.invalid', secret: 'a'.repeat(64), fetch: transport, companionContract: overrides.contract ?? false, secureCookie: false, prototypeAccount: overrides.prototype ? { userId: 'a', apiKey: 'mk_test_a' } : null });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const call = (path: string, method = 'GET', body?: unknown, cookie?: string, extra?: Record<string,string>) => fetch(base + '/api/v1/' + path, {
    method, headers: { 'X-Mindmate-Request': '1', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...extra },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  try {
    const login = await call('auth/login', 'POST', { userId: 'a', apiKey: 'mk_test_a' });
    const cookie = login.headers.get('set-cookie')?.split(';')[0] ?? '';
    await run({ call, calls, cookie });
  } finally { await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())); }
}

test('profile edit preserves revision and uses the signed-in account', async () => harness(async ({ call, cookie, calls }) => {
  assert.equal((await call('profile/preferences')).status, 401);
  const path = 'profile/preferences?userId=b';
  const initial = (await (await call(path, 'GET', undefined, cookie)).json()).data;
  assert.deepEqual(initial, {user_name:'a', robot_name:null, persona:null, version:'a'.repeat(64)});
  const edit = {user_name:'호칭', robot_name:'로봇', persona:'존댓말', expected_version:initial.version};
  const saved = await call(path, 'PATCH', {...edit, user_id:'b', api_key:'ignored'}, cookie);
  assert.equal(saved.status, 200);
  assert.deepEqual(calls.at(-1), {path:'/users/a/profile', method:'PATCH', key:'mk_test_a', body:edit});
  assert.equal((await saved.json()).data.persona, '존댓말');
  assert.equal((await call(path, 'PATCH', {...edit, expected_version:'b'.repeat(64)}, cookie)).status, 409);
  assert.equal((await call(path, 'PATCH', {...edit, persona:'  '}, cookie)).status, 400);
}));
test('memory progress returns only signed-in queue counts and has no write operation', async () => harness(async ({ call, cookie, calls }) => {
  assert.equal((await call('memory-pending')).status, 401);
  assert.deepEqual((await (await call('memory-pending?userId=b','GET',undefined,cookie)).json()).data,
    {pending_count:6, batch_size:5});
  assert.equal(calls.at(-1)?.path, '/users/a/memory-pending/status');
  assert.equal((await call('memory-pending', 'POST', {}, cookie)).status, 404);
}));
test('login uses HttpOnly encrypted cookie, never returns API key', async () => harness(async ({ call }) => {
  const res = await call('auth/login', 'POST', { userId: 'b', apiKey: 'mk_test_b' });
  const cookie = res.headers.get('set-cookie')!;
  assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Strict/);
  assert.ok(!cookie.includes('mk_test_b'));
  const body = await res.text(); assert.ok(!body.includes('apiKey')); assert.ok(!body.includes('must-not-be-returned'));
}));
test('simultaneous users keep separate upstream identity and key', async () => harness(async ({ call, cookie }) => {
  const loginB = await call('auth/login', 'POST', { userId: 'b', apiKey: 'mk_test_b' });
  const b = loginB.headers.get('set-cookie')!.split(';')[0];
  const [ra, rb] = await Promise.all([call('facts', 'GET', undefined, cookie), call('facts', 'GET', undefined, b)]);
  assert.equal((await ra.json()).data[0].user_id, 'a');
  assert.equal((await rb.json()).data[0].user_id, 'b');
}));
test('unauthenticated and tampered cookie requests cannot read data', async () => harness(async ({ call, cookie }) => {
  assert.equal((await call('facts')).status, 401);
  const [name, value] = cookie.split('=');
  assert.equal((await call('facts', 'GET', undefined, name + '=' + (value[0] === 'A' ? 'B' : 'A') + value.slice(1))).status, 401);
}));
test('usage history uses cookie identity, validates pagination, and exposes no write route', async () => harness(async ({ call, cookie, calls }) => {
  assert.equal((await call('usage')).status, 401);
  const cursor = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const response = await call('usage?userId=b&before='+cursor, 'GET', undefined, cookie);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.items[0].user_id, 'a');
  assert.equal(calls.at(-1)?.path, '/users/a/usage-sessions?limit=20&before='+cursor);
  assert.equal((await call('usage?before=invalid', 'GET', undefined, cookie)).status, 400);
  assert.equal((await call('usage', 'PUT', {}, cookie)).status, 404);
}));
test('usage backend failure is not shown as an empty history', async () => harness(async ({ call, cookie }) => {
  assert.equal((await call('usage','GET',undefined,cookie)).status,502);
}, { fail:'GET /users/a/usage-sessions' }));
test('failed auth is never upgraded to a session', async () => harness(async ({ call }) => {
  const r = await call('auth/login', 'POST', { userId: 'a', apiKey: 'wrong' });
  assert.equal(r.status, 401); assert.equal(r.headers.get('set-cookie'), null);
}));
test('upstream outage cannot create a session', async () => harness(async ({ call }) => {
  const r = await call('auth/login', 'POST', { userId: 'a', apiKey: 'mk_test_a' });
  assert.equal(r.status, 502); assert.equal(r.headers.get('set-cookie'), null);
}, { fail: 'GET /users/a' }));
test('profile must match requested user', async () => harness(async ({ call }) => {
  const r = await call('auth/login', 'POST', { userId: 'a', apiKey: 'mk_test_a' });
  assert.equal(r.status, 502);
}, { maliciousProfile: true }));
test('browser cannot choose upstream or impersonate through query', async () => harness(async ({ call, calls, cookie }) => {
  await call('facts?userId=b&baseUrl=http://evil.invalid', 'GET', undefined, cookie);
  assert.equal(calls.at(-1)?.path, '/users/a/facts?include_expired=true');
  assert.equal(calls.at(-1)?.key, 'mk_test_a');
}));
test('cross-origin mutation rejected before forwarding', async () => harness(async ({ call, calls, cookie }) => {
  const count = calls.length;
  const r = await call('facts/1', 'DELETE', { confirm: true }, cookie, { Origin: 'https://evil.invalid' });
  assert.equal(r.status, 403); assert.equal(calls.length, count);
}));
test('mutation requires non-simple header', async () => harness(async ({ call, cookie }) => {
  assert.equal((await call('facts/1', 'DELETE', { confirm: true }, cookie, { 'X-Mindmate-Request': '' })).status, 403);
}));
test('delete requires explicit confirmation', async () => harness(async ({ call, cookie, calls }) => {
  assert.equal((await call('facts/1', 'DELETE', {}, cookie)).status, 400);
  assert.ok(!calls.some(c => c.method === 'DELETE'));
}));
test('delete upstream failure is not success and does not leak response body', async () => harness(async ({ call, cookie }) => {
  const r = await call('facts/1', 'DELETE', { confirm: true }, cookie);
  assert.equal(r.status, 502);
  const body = await r.text(); assert.ok(!body.includes('mk_private')); assert.equal(JSON.parse(body).success, false);
}, { fail: 'DELETE /users/a/facts/1' }));
test('404 on delete remains 404', async () => harness(async ({ call, cookie }) => {
  assert.equal((await call('facts/404', 'DELETE', { confirm: true }, cookie)).status, 404);
}));
test('edit fails closed when server schema lacks PATCH', async () => harness(async ({ call, cookie, calls }) => {
  assert.equal((await call('facts/1', 'PATCH', { content: 'new' }, cookie)).status, 501);
  assert.ok(!calls.some(c => c.method === 'PATCH'));
}, { editMissing: true }));

test('memory edit sends original content and strips identity and unsupported fields', async () => harness(async ({ call, cookie, calls }) => {
  assert.equal((await call('facts/1','PATCH',{content:'new'},cookie)).status,400);
  assert.equal((await call('facts/1','PATCH',{content:'new',expected_content:'old',userId:'b',summary_for_prompt:'injected'},cookie)).status,200);
  assert.equal(calls.at(-1)?.path,'/users/a/facts/1');
  assert.deepEqual(calls.at(-1)?.body,{content:'new',expected_content:'old'});
}));

test('task deletion requires confirmation and revision and preserves upstream conflict', async () => harness(async ({ call, cookie, calls }) => {
  assert.equal((await call('tasks/1','DELETE',{confirm:true,revision:0})).status,401);
  for (const body of [{revision:0},{confirm:true},{confirm:true,revision:-1}]) {
    assert.equal((await call('tasks/1','DELETE',body,cookie)).status,400);
  }
  assert.equal((await call('tasks/1','DELETE',{confirm:true,revision:2,userId:'b'},cookie)).status,200);
  assert.equal(calls.at(-1)?.path,'/users/a/future-tasks/1');
  assert.deepEqual(calls.at(-1)?.body,{revision:2});
  assert.equal((await call('tasks/409','DELETE',{confirm:true,revision:2},cookie)).status,409);
}, {contract:true}));

test('failed task deletion remains a failure', async () => harness(async ({ call, cookie }) => {
  assert.equal((await call('tasks/1','DELETE',{confirm:true,revision:0},cookie)).status,502);
}, {contract:true,fail:'DELETE /users/a/future-tasks/1'}));
test('schema unavailable disables mutation', async () => harness(async ({ call, cookie }) => {
  assert.equal((await call('facts/1', 'DELETE', { confirm: true }, cookie)).status, 501);
}, { schemaFail: true }));
test('no speculative companion API is called by default', async () => harness(async ({ call, cookie, calls }) => {
  assert.equal((await call('settings', 'GET', undefined, cookie)).status, 501);
  assert.ok(!calls.some(c => c.path.includes('proactive-settings')));
}));
test('old demo, global config, and destructive bulk routes are absent', async () => harness(async ({ call, cookie }) => {
  for (const route of ['robot/status', 'server/config', 'facts/extract-all?reset=true']) {
    assert.equal((await call(route, 'GET', undefined, cookie)).status, 404);
  }
}));
test('reads do not extract or build memory cache', async () => harness(async ({ call, cookie, calls }) => {
  for (const path of ['profile', 'facts', 'sessions', 'tasks', 'capabilities']) assert.equal((await call(path, 'GET', undefined, cookie)).status, 200);
  assert.ok(!calls.some(c => /extract|memory-pack/.test(c.path)));
}));
test('settings preserve overnight intervals and settings revision', async () => harness(async ({ call, cookie, calls }) => {
  const body = { enabled: true, timezone: 'Asia/Seoul', windows: [{ day: 1, start: '22:00', end: '02:00' }], pause_until: null, settings_version: 3 };
  assert.equal((await call('settings', 'PUT', body, cookie)).status, 200);
  assert.deepEqual(calls.at(-1)?.body, body);
}, { contract: true }));
test('invalid timezone, equal time range and missing revision rejected', async () => harness(async ({ call, cookie }) => {
  const good = { enabled: true, timezone: 'Asia/Seoul', windows: [], pause_until: null, settings_version: 3 };
  for (const body of [{ ...good, timezone: 'invalid' }, { ...good, settings_version: undefined }, { ...good, windows: [{ day: 1, start: '22:00', end: '22:00' }] }]) {
    assert.equal((await call('settings', 'PUT', body, cookie)).status, 400);
  }
}, { contract: true }));
test('date-only task remains date-only and revision conflict is explicit', async () => harness(async ({ call, cookie, calls }) => {
  const b = { title: 'date only', due_date: '2099-05-04', due_time: null, status: 'pending', revision: 2 };
  assert.equal((await call('tasks/1', 'PATCH', b, cookie)).status, 200);
  assert.equal(calls.at(-1)?.body.time_precision, 'date');
  assert.equal(calls.at(-1)?.body.due_time, null);
  assert.equal((await call('tasks/409', 'PATCH', b, cookie)).status, 409);
  assert.equal((await call('tasks/1', 'PATCH', { ...b, due_date: '2099-02-30' }, cookie)).status, 400);
  const before = calls.length;
  assert.equal((await call('tasks/1', 'PATCH', { ...b, due_date: null }, cookie)).status, 400);
  assert.ok(!calls.slice(before).some(c => c.method === 'PATCH'));
}, { contract: true }));
test('logout clears cookie and API responses are never cacheable', async () => harness(async ({ call, cookie }) => {
  const r = await call('auth/logout', 'POST', undefined, cookie);
  assert.match(r.headers.get('set-cookie')!, /Expires=Thu, 01 Jan 1970/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
}));
test('date helpers use local calendar and preserve unknown time', () => {
  const now = new Date('2026-11-09T16:00:00Z');
  assert.equal(dateInZone(now, 'Asia/Seoul'), '2026-11-10');
  const t = { status: 'pending', due_date: '2026-11-10', due_time: null, scheduled_at: null, timezone: 'Asia/Seoul' } as Task;
  assert.equal(taskExpired(t, now), false); assert.equal(taskWhen(t), '2026-11-10');
  assert.equal(taskExpired({ ...t, due_date: '2026-11-09' }, now), true);
  assert.equal(dateInZone(new Date(tomorrowInZone('Asia/Seoul', now)), 'Asia/Seoul'), '2026-11-11');
});

test('empty configured session secret is rejected', () => {
  assert.throws(() => createApi({ secret: '' }), /SESSION_SECRET/);
});

test('prototype default creates a verified session without exposing its key', async () => harness(async ({ call }) => {
  const auth = await call('auth');
  assert.deepEqual((await auth.json()).data, { authenticated: false, defaultAvailable: true });
  const r = await call('auth/default', 'POST', { userId: 'b', apiKey: 'mk_test_b' });
  assert.equal(r.status, 200);
  const raw = await r.text(); assert.ok(!raw.includes('mk_test'));
  assert.equal(JSON.parse(raw).data.userId, 'a');
  const cookie = r.headers.get('set-cookie')!.split(';')[0];
  assert.equal((await (await call('profile', 'GET', undefined, cookie)).json()).data.userId, 'a');
}, { prototype: true }));
test('prototype access is opt-in and cannot hide upstream authentication failure', async () => {
  await harness(async ({ call }) => { assert.equal((await call('auth/default', 'POST')).status, 404); });
  await harness(async ({ call }) => {
    const r = await call('auth/default', 'POST');
    assert.equal(r.status, 502); assert.equal(r.headers.get('set-cookie'), null);
  }, { prototype: true, fail: 'GET /users/a' });
});
test('Vercel internal rewrite preserves authentication and routing', async () => harness(async ({ call, cookie }) => {
  const r = await call('unused?__path=%2Fv1%2Ffacts', 'GET', undefined, cookie);
  assert.equal(r.status, 200); assert.equal((await r.json()).data[0].user_id, 'a');
  const bad = await call('unused?__path=https%3A%2F%2Fevil.invalid', 'GET', undefined, cookie);
  assert.equal(bad.status, 400);
}));


test('alarm window starts exactly 48 hours before a timed task and excludes elapsed/completed tasks', () => {
  const now = new Date('2026-11-10T03:00:00Z');
  const t = { task_id: 1, status: 'pending', due_date: '2026-11-12', due_time: '12:00', scheduled_at: '2026-11-12T12:00:00+09:00', timezone: 'Asia/Seoul' } as Task;
  assert.equal(alarmDue(t, now), true);
  assert.equal(alarmDue(t, new Date(+now - 1)), false);
  assert.equal(alarmDue(t, new Date(t.scheduled_at!)), false);
  assert.equal(alarmDue({ ...t, status: 'completed' }, now), false);
  assert.equal(alarmDue({ ...t, status: 'cancelled' }, now), false);
  assert.equal(alarmDue({ ...t, scheduled_at: null }, now), false);
});

test('date-only alarms use the task local date through its end without inventing a time', () => {
  const t = { status: 'pending', due_date: '2026-11-12', due_time: null, scheduled_at: null, timezone: 'Asia/Seoul' } as Task;
  assert.equal(alarmDue(t, new Date('2026-11-09T14:59:59Z')), false);
  assert.equal(alarmDue(t, new Date('2026-11-09T15:00:00Z')), true);
  assert.equal(alarmDue(t, new Date('2026-11-12T14:59:59Z')), true);
  assert.equal(alarmDue(t, new Date('2026-11-12T15:00:00Z')), false);
  assert.equal(taskWhen(t), '2026-11-12');
});

test('actual task list excludes undated and past entries without reinterpreting old relative quotes', () => {
  const now = new Date('2026-11-10T03:00:00Z');
  const base = { status: 'pending', timezone: 'Asia/Seoul', due_date: null, due_time: null, scheduled_at: null } as Task;
  const week = { ...base, task_id: 2, source_quote: '다음 주에 발표 자료 준비할 거야' };
  const rows = visibleTasks([
    { ...base, task_id: 1, title: '막연한 계획', source_quote: '언젠가 운동해야겠어' },
    week,
    { ...base, task_id: 3, due_date: '2026-11-09' },
    { ...base, task_id: 4, due_date: '2026-11-11' },
    { ...base, task_id: 5, title: '다음 주라는 제목만 있는 계획' },
  ], now);
  assert.deepEqual(rows.map(t => t.task_id), [4]);
  assert.equal(alarmDue(week, now), false);
});

// Weekly hourly settings: server remains the source of truth.
import { emptyWeek, effectiveWindows, normalizeSettings } from '../src/utils/schedule';
test('weekly settings forward only authenticated identity and preserve disabled selections', async () => harness(async ({ call, cookie, calls }) => {
  const week = emptyWeek(); week[1] = { day: 1, enabled: true, hours: [0,23] }; week[6].hours = [12];
  const body = { enabled: true, timezone: 'Asia/Seoul', windows: effectiveWindows(week), weekly_schedule: week, pause_until: null, settings_version: 3, user_id: 'victim' };
  assert.equal((await call('settings','PUT',body,cookie)).status,200);
  assert.ok(calls.at(-1)?.path.endsWith('/proactive-settings'));
  assert.ok(!calls.at(-1)?.path.includes('victim'));
  assert.equal(calls.at(-1)?.body.user_id,undefined);
  assert.deepEqual(calls.at(-1)?.body.weekly_schedule[6],{day:6,enabled:false,hours:[12]});
  assert.equal(calls.at(-1)?.body.windows.at(-1).end,'24:00');
}, { contract: true }));
test('weekly proxy rejects duplicate days and out of range hours', async () => harness(async ({ call, cookie }) => {
  for (const mutate of [(w: any[])=>w[0].hours=[24], (w: any[])=>w[0].hours=[1,1], (w: any[])=>w[1].day=0]) {
    const week=emptyWeek();mutate(week);
    assert.equal((await call('settings','PUT',{enabled:true,timezone:'Asia/Seoul',windows:[],weekly_schedule:week,pause_until:null,settings_version:0},cookie)).status,400);
  }
}, { contract: true }));
test('hourly conversion handles Sunday wrap and does not round minute windows', () => {
  const base={enabled:true,timezone:'Asia/Seoul',pause_until:null,settings_version:0,applied_settings_version:null};
  const n=normalizeSettings({...base,windows:[{day:6,start:'23:00',end:'02:00'}]});
  assert.deepEqual(n.weekly_schedule?.[6].hours,[23]);
  assert.deepEqual(n.weekly_schedule?.[0].hours,[0,1]);
  const partial=normalizeSettings({...base,windows:[{day:1,start:'09:30',end:'11:00'}]});
  assert.equal(partial.weekly_schedule,undefined);
});
