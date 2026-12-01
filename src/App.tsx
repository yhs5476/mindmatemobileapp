import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Brain, CalendarDays, Bell, Settings2, Bot, ArrowRight, WifiOff } from 'lucide-react';
import { request, message } from './api';
import type { Capabilities, Profile } from './mobile-types';
import { MemoryView } from './components/mobile/MemoryView';
import { TaskView } from './components/mobile/TaskView';
import { NotificationsView } from './components/mobile/NotificationsView';
import { SettingsView } from './components/mobile/SettingsView';
import { DeliveriesProvider, DeliveryBanner } from './components/mobile/Deliveries';
import { detachBrowserPush, existingSubscription } from './push-browser';
import { TaskNoticesProvider, TaskNoticeBanner } from './components/mobile/TaskNotices';
import './mobile.css';

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <main className="app-main"><div role="alert" className="card"><h1>화면 로딩 실패</h1><p>연결·서버 상태 확인 후 재시도</p><button onClick={() => window.location.reload()}>다시 열기</button></div></main> : this.props.children; }
}
type Tab = 'memory' | 'tasks' | 'notifications' | 'settings';
const tabs = [
  { id: 'memory' as Tab, label: '기억', icon: Brain },
  { id: 'tasks' as Tab, label: '할 일', icon: CalendarDays },
  { id: 'notifications' as Tab, label: '알림', icon: Bell },
  { id: 'settings' as Tab, label: '설정', icon: Settings2 },
];
function MobileApp() {
  const [account, setAccount] = useState<{ profile: Profile; caps: Capabilities } | null>(null);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>(location.hash === '#notifications' ? 'notifications' : 'memory');
  const [online, setOnline] = useState(navigator.onLine);
  const [defaultAvailable, setDefaultAvailable] = useState(false);
  const identityEpoch = useRef(0);
  const loadAccount = useCallback(async (signal?: AbortSignal) => {
    const epoch = identityEpoch.current;
    const [profile, caps] = await Promise.all([request<Profile>('profile', { signal }), request<Capabilities>('capabilities', { signal })]);
    if (!signal?.aborted && epoch === identityEpoch.current) setAccount({ profile, caps });
  }, []);
  useEffect(() => {
    // Purge the legacy plaintext key; never silently log in with it.
    try { localStorage.removeItem('mindmate_active_user'); } catch { /* Storage can be disabled. */ }
    const controller = new AbortController();
    request<{ authenticated: boolean; defaultAvailable: boolean }>('auth', { signal: controller.signal }).then(async s => {
      if (controller.signal.aborted) return;
      setDefaultAvailable(!!s.defaultAvailable);
      if (!s.authenticated) await detachBrowserPush().catch(() => null);
      if (controller.signal.aborted) return;
      if (!s.authenticated && s.defaultAvailable) await request('auth/default', { method: 'POST', signal: controller.signal });
      if (s.authenticated || s.defaultAvailable) await loadAccount(controller.signal);
    }).catch(e => { if (!controller.signal.aborted) setError(message(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    const expire = () => { identityEpoch.current++; setAccount(null); setApiKey(''); setError('계정 연결 만료 · 재연결 필요'); void detachBrowserPush().catch(() => {}); };
    const openNotifications = (event: MessageEvent) => { if (event.data?.type === 'mindmate:open-notifications') setTab('notifications'); };
    navigator.serviceWorker?.addEventListener('message', openNotifications);
    const connected = () => setOnline(navigator.onLine);
    window.addEventListener('mindmate:auth-expired', expire);
    window.addEventListener('online', connected); window.addEventListener('offline', connected);
    return () => { controller.abort(); navigator.serviceWorker?.removeEventListener('message', openNotifications); window.removeEventListener('mindmate:auth-expired', expire); window.removeEventListener('online', connected); window.removeEventListener('offline', connected); };
  }, [loadAccount]);
  const login = async (event: React.FormEvent) => {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError('');
    identityEpoch.current++;
    try {
      await detachBrowserPush().catch(() => null);
      await request('auth/login', { method: 'POST', body: { userId: userId.trim(), apiKey: apiKey.trim() } });
      setApiKey(''); await loadAccount(); setTab(location.hash === '#notifications' ? 'notifications' : 'memory');
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  const logout = async () => {
    const pushCleared = await clearPushForAccount();
    await request('auth/logout', { method: 'POST' });
    identityEpoch.current++;
    setAccount(null); setApiKey(''); setUserId(''); setError(pushCleared ? '' : '계정 연결 해제 · 기기 알림 해제 여부 확인 필요'); setTab('memory');
  };
  const changeAccount = async (credentials?: { userId: string; apiKey: string }) => {
    const pushCleared = await clearPushForAccount();
    // Keep the current account intact when the new credentials fail verification.
    await request(credentials ? 'auth/login' : 'auth/default', { method: 'POST', body: credentials });
    identityEpoch.current++;
    setAccount(null); setApiKey(''); setError(pushCleared ? '' : '이전 기기 알림 해제 여부 확인 필요'); setLoading(true);
    try { await loadAccount(); setTab('settings'); }
    catch (e) { setError(message(e)); }
    finally { setLoading(false); }
  };
  const clearPushForAccount = async () => {
    let endpoint: string | null = null, detached = false, removed = false;
    try {
      const subscription = await existingSubscription();
      if (!subscription) return true;
      endpoint = subscription.endpoint;
      detached = await subscription.unsubscribe();
      window.dispatchEvent(new Event('mindmate:push-changed'));
    } catch { /* Still try the server, and never retain an account just for Push. */ }
    if (endpoint && account?.caps.webPush) {
      try { await request('push/subscriptions', { method: 'DELETE', body: { endpoint } }); removed = true; }
      catch { /* A detached endpoint is unusable; the server can retire it on 410. */ }
    }
    return detached || removed;
  };
  return <>
    <header className="app-header"><div><a className="brand" href="/" aria-label="MindMate 처음으로"><span className="avatar"><Bot size={24}/></span><span>MindMate</span></a>{account && <button className="account-chip" onClick={() => setTab('settings')}>{account.profile.userName}</button>}</div></header>
    {!online && <div role="status" className="offline-banner"><WifiOff size={16}/>인터넷 연결 끊김 · 저장 상태 확인 필요</div>}
    <main className="app-main">
      {loading ? <p role="status" className="empty">연결 확인 중…</p> : !account ? <section className="login">
        <h1>계정 연결</h1>
        <form className="card" onSubmit={login}>
          <label>사용자 ID<input name="username" autoComplete="username" value={userId} onChange={e => setUserId(e.target.value)} required maxLength={128} spellCheck={false} autoCapitalize="none"/></label>
          <label>API 키<input name="password" type="password" autoComplete="current-password" placeholder="mk_…" value={apiKey} onChange={e => setApiKey(e.target.value)} required maxLength={512} spellCheck={false}/></label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary wide" disabled={busy || !userId.trim() || !apiKey.trim()}>{busy ? '연결 확인 중…' : '계정 연결'}<ArrowRight size={18}/></button>
          {defaultAvailable && <button type="button" className="wide" disabled={busy} onClick={async () => { setBusy(true); setError(''); try { await changeAccount(); } catch (e) { setError(message(e)); } finally { setBusy(false); } }}>기본 테스트 계정으로 연결</button>}
          <p className="muted small">API 키: 계정 인증용 · 브라우저 평문 저장 없음</p>
        </form>
      </section> : <>
        {error && <p role="alert" className="error">{error}</p>}
        {!account.caps.schemaAvailable && <p className="notice">서버 기능 정보 확인 실패 · 조회만 가능</p>}
        <DeliveriesProvider key={account.profile.userId} enabled={account.caps.deliveries}>
          <TaskNoticesProvider enabled={!!account.caps.taskNotices}>
          <DeliveryBanner/>
          {tab !== 'notifications' && <TaskNoticeBanner/>}
          {tab === 'memory' && <MemoryView caps={account.caps}/>}
          {tab === 'tasks' && <TaskView caps={account.caps}/>}
          {tab === 'notifications' && <NotificationsView caps={account.caps}/>}
          {tab === 'settings' && <SettingsView caps={account.caps} profile={account.profile} logout={logout} defaultAvailable={defaultAvailable} changeAccount={changeAccount} refreshCapabilities={() => { void loadAccount().catch(e => setError(message(e))); }}/>}
          </TaskNoticesProvider>
        </DeliveriesProvider>
      </>}
    </main>
    {account && <nav className="app-nav" aria-label="주 메뉴"><div>{tabs.map(t => <button key={t.id} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}><t.icon size={21}/><span>{t.label}</span></button>)}</div></nav>}
  </>;
}
export default function App() { return <ErrorBoundary><MobileApp/></ErrorBoundary>; }
