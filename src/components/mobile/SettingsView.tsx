import { useEffect, useRef, useState } from 'react';
import { Bot, RefreshCw, LogOut } from 'lucide-react';
import { useResource, request, message } from '../../api';
import type { Capabilities, Device, Profile, ProactiveSettings } from '../../mobile-types';
import { timestamp, tomorrowInZone } from '../../utils/dates';
import { Modal, ResourceState } from './Common';
import { WeeklySchedule } from './WeeklySchedule';
import { UsageHistory } from './UsageHistory';
import { ProfileEditor } from './ProfileEditor';
import { ResponseLanguage } from './ResponseLanguage';
import { ExhibitionReminders } from './ExhibitionReminders';
import { FrequencyPicker } from './FrequencyPicker';
import { VoiceLibrary } from './VoiceLibrary';
import { VoicePicker } from './VoicePicker';
import { AvatarSettings } from './AvatarSettings';
import { PushSettings } from './PushSettings';
import { emptyWeek, normalizeSettings, withWeek } from '../../utils/schedule';

export function SettingsView({ caps, profile, logout, refreshCapabilities, defaultAvailable, changeAccount }: { caps: Capabilities; profile: Profile; logout: () => Promise<void>; refreshCapabilities: () => void; defaultAvailable: boolean; changeAccount: (credentials?: { userId: string; apiKey: string }) => Promise<void> }) {
  const device = useResource<Device>(caps.device ? 'device' : null);
  const settings = useResource<ProactiveSettings>(caps.settings ? 'settings' : null);
  const [draft, setDraft] = useState<ProactiveSettings | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [unlink, setUnlink] = useState(false);
  const [changingAccount, setChangingAccount] = useState(false);
  const [nextUserId, setNextUserId] = useState('');
  const [nextApiKey, setNextApiKey] = useState('');
  const [voiceLibraryChange, setVoiceLibraryChange] = useState(0);
  const [voiceSelectionChange, setVoiceSelectionChange] = useState(0);
  const [changingIdentity, setChangingIdentity] = useState(false);
  const switchTo = async (useDefault = false) => {
    setBusy(true); setChangingIdentity(true); setError('');
    try { await changeAccount(useDefault ? undefined : { userId: nextUserId.trim(), apiKey: nextApiKey.trim() }); setNextApiKey(''); setChangingAccount(false); }
    catch (e) { setError(message(e)); } finally { setBusy(false); setChangingIdentity(false); }
  };
  useEffect(() => { if (settings.data) setDraft(normalizeSettings(settings.data)); }, [settings.data]);
  useEffect(() => {
    if (!caps.device) return;
    const timer = setInterval(device.reload, 30000);
    return () => clearInterval(timer);
  }, [caps.device, device.reload]);
  async function mutate(path: string, method: string, body?: unknown) {
    setBusy(true); setError(''); setNotice('');
    try {
      await request(path, { method, body });
      // Server persistence and device acknowledgement are separate states.
      setNotice(path === 'settings' ? '서버 저장 완료 · 로봇 반영 상태 별도 확인' : '연결 정보 갱신 완료');
      setUnlink(false); setCode(''); device.reload(); settings.reload();
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  const applied = draft && device.data?.applied_settings_version !== null && device.data?.applied_settings_version !== undefined
    ? device.data.applied_settings_version : settings.data?.applied_settings_version;
  const dirty = !!draft && !!settings.data && JSON.stringify(draft) !== JSON.stringify(normalizeSettings(settings.data));
  const deviceVersion = device.data?.applied_settings_version;
  const serverVersion = settings.data?.settings_version;
  const lastDeviceRevision = useRef<number | null>(null);
  useEffect(() => {
    if (!dirty && !busy && typeof deviceVersion === 'number' &&
        typeof serverVersion === 'number' && deviceVersion > serverVersion && lastDeviceRevision.current !== deviceVersion) {
      lastDeviceRevision.current = deviceVersion;
      settings.reload();
    }
  }, [deviceVersion, serverVersion, dirty, busy, settings.reload]);
  return <section>
    <div className="section-heading"><h1>설정</h1><button className="icon-button" aria-label="연결 기능 다시 확인" onClick={() => { refreshCapabilities(); device.reload(); settings.reload(); }}><RefreshCw size={20}/></button></div>
    {error && <p role="alert" className="error">{error}</p>}
    {notice && <p role="status" className="success">{notice}</p>}
    <article className="card">
      <div className="row"><div className="avatar"><Bot size={24}/></div><div><h2>{profile.userName}</h2></div></div>
      <div className="account-line"><span className="muted">사용자 ID</span><span>{profile.userId}</span></div>
      {caps.profileEdit && <ProfileEditor onSaved={() => { setNotice('프로필 저장 완료'); refreshCapabilities(); }}/>}
      <div className="row wrap"><button disabled={busy} onClick={() => { setChangingAccount(v => !v); setNextUserId(profile.userId); setNextApiKey(''); }}>계정 변경</button>
      {defaultAvailable && <button disabled={busy} onClick={() => void switchTo(true)}>기본 테스트 계정으로 돌아가기</button>}</div>
      {changingAccount && <form onSubmit={e => { e.preventDefault(); void switchTo(); }}>
        <label>변경할 사용자 ID<input autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={128} required value={nextUserId} onChange={e => setNextUserId(e.target.value)}/></label>
        <label>변경할 API 키<input type="password" autoComplete="current-password" maxLength={512} required value={nextApiKey} onChange={e => setNextApiKey(e.target.value)}/></label>
        <div className="row wrap"><button type="submit" className="primary" disabled={busy || !nextUserId.trim() || !nextApiKey.trim()}>{busy ? '확인 중…' : '이 계정 적용'}</button><button type="button" disabled={busy} onClick={() => { setChangingAccount(false); setNextApiKey(''); }}>취소</button></div>
      </form>}
      <button disabled={busy} onClick={async () => { setBusy(true); setChangingIdentity(true); try { await logout(); } catch (e) { setError(message(e)); } finally { setBusy(false); setChangingIdentity(false); } }}><LogOut size={16}/>계정 연결 해제</button>
    </article>
    {caps.responseLanguage && !changingIdentity && <ResponseLanguage key={`language:${profile.userId}`} userId={profile.userId}/>}
    {caps.voices && caps.voiceSettings && <VoicePicker personalPreview={!!caps.personalVoicePreview}
      libraryChange={voiceLibraryChange} saved={() => setVoiceSelectionChange(v => v + 1)}/>}
    {caps.voices && <VoiceLibrary selectionChange={voiceSelectionChange} libraryChanged={() => setVoiceLibraryChange(v => v + 1)}/>}
    {caps.avatars && !changingIdentity && <AvatarSettings key={`avatar:${profile.userId}`}/>}
    {caps.exhibitionReminders && <ExhibitionReminders/>}
    <PushSettings enabled={!!caps.webPush}/>
    <UsageHistory enabled={!!caps.usage}/>
    <article className="card">
      <h2>내 로봇</h2>
      {!caps.device ? <p className="muted">로봇 연결 준비 중</p> : <>
        <ResourceState {...device}/>
        {device.data ? <><div className="row between"><h3>{device.data.name}</h3><span className="pill">{device.data.online ? '온라인' : '오프라인'}</span></div><p className="small">마지막 통신: {timestamp(device.data.last_seen_at)}</p>{caps.pair && <button disabled={busy} onClick={() => setUnlink(true)}>로봇 연결 해제</button>}</> : !device.loading && !device.error && <p>연결된 로봇이 없습니다.</p>}
      </>}
      {caps.pair && !device.data && !device.loading && !device.error && <form onSubmit={e => { e.preventDefault(); void mutate('device/pair', 'POST', { code }); }}><label>로봇에 표시된 일회용 연결 코드<input value={code} autoComplete="off" maxLength={128} onChange={e => setCode(e.target.value)}/></label><button className="primary" disabled={busy || !code.trim()}>로봇 연결</button></form>}
    </article>
    <article className="card">
      <h2>먼저 말 걸기</h2>
      {!caps.settings ? <p className="muted">설정 연결 준비 중</p> : <>
        <ResourceState {...settings}/>
        {draft && !settings.loading && !settings.error && <form onSubmit={e => { e.preventDefault(); void mutate('settings', 'PUT', draft); }}>
          <p className="pill">{Number.isInteger(applied) && Number.isInteger(settings.data?.settings_version) && applied === settings.data?.settings_version ? '시간표 적용 완료' : '시간표 적용 대기'}</p>
          {dirty && <p role="status" className="notice">저장하지 않은 변경 있음</p>}
          <fieldset disabled={busy} className="schedule-fieldset">
          <label className="check"><input type="checkbox" checked={draft.enabled} onChange={e => setDraft({ ...draft, enabled: e.target.checked })}/>먼저 말 걸기 사용</label>
          {draft.proactive_frequency && <FrequencyPicker value={draft.proactive_frequency}
            onChange={value => setDraft({ ...draft, proactive_frequency: value })}/>}
          {!draft.enabled && <p className="small muted">먼저 말 걸기 꺼짐</p>}
          <p className="small muted">시간을 정하지 않은 일정은 당일 첫 허용 시간에 푸시 알림</p>
          <label>시간대<input value={draft.timezone} placeholder="Asia/Seoul" onChange={e => setDraft({ ...draft, timezone: e.target.value })}/></label>
          {draft.weekly_schedule ? <WeeklySchedule week={draft.weekly_schedule} disabled={busy} onChange={week => setDraft(withWeek(draft, week))}/> : <div className="notice"><div><p>기존 설정: 분 단위. 새 시간표로 전환 시 시간 선택 초기화. 저장 전까지 기존 설정 유지.</p><button type="button" onClick={() => setDraft(withWeek(draft, emptyWeek()))}>1시간 단위 시간표로 새로 설정</button></div></div>}
          {!draft.windows.length && <p className="small muted">허용 시간 없음</p>}
          {draft.pause_until && <p className="small">일시정지 종료: {timestamp(draft.pause_until)}</p>}
          <div className="row wrap">
            <button type="button" disabled={busy} onClick={() => { try { setDraft({ ...draft, pause_until: tomorrowInZone(draft.timezone) }); } catch { setError('시간대 확인 필요 (예: Asia/Seoul)'); } }}>오늘 잠시 끄기</button>
            <button type="button" disabled={busy || !draft.pause_until} onClick={() => setDraft({ ...draft, pause_until: null })}>일시정지 해제</button>
          </div>
          </fieldset>
          <div className="schedule-save row wrap"><button className="primary" disabled={busy}>{busy ? '저장 중…' : '설정 저장'}</button><button type="button" disabled={busy} onClick={() => { setNotice(''); setError(''); settings.reload(); }}>저장된 설정 불러오기</button></div>
        </form>}
      </>}
    </article>
    <details className="card"><summary>홈 화면에 추가</summary><p className="muted">iPhone: Safari 공유 메뉴 · Android: 브라우저 메뉴</p><p className="muted">사용 시 서버 연결 필요</p></details>
    {unlink && <Modal title="로봇 연결 해제" close={() => setUnlink(false)} busy={busy}><p>이 계정과 로봇의 연결을 해제합니다.</p><button className="danger" disabled={busy} onClick={() => void mutate('device', 'DELETE', { confirm: true, revision: device.data?.revision })}>연결 해제</button></Modal>}
  </section>;
}
