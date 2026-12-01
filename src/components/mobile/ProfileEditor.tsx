import { useEffect, useRef, useState } from 'react';
import { message, request, useResource } from '../../api';
import { Modal, ResourceState } from './Common';

type Preferences = { user_name: string | null; robot_name: string | null; persona: string | null; version: string };

export function ProfileEditor({ onSaved }: { onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const profile = useResource<Preferences>(open ? 'profile/preferences' : null);
  const [draft, setDraft] = useState<Preferences | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => setDraft(profile.data), [profile.data]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true); setError('');
    try {
      const { version, ...fields } = draft;
      await request('profile/preferences', { method: 'PATCH', body: { ...fields, expected_version: version }, signal: controller.signal });
      if (!controller.signal.aborted) { setOpen(false); onSaved(); }
    } catch (e) { if (!controller.signal.aborted) setError(message(e)); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <>
    <button onClick={() => { setOpen(true); setError(''); }}>프로필 수정</button>
    {open && <Modal title="프로필 수정" close={() => setOpen(false)} busy={busy}>
      <ResourceState {...profile}/>
      {profile.data && draft && <form onSubmit={save}>
        <label>사용자 호칭<input required maxLength={80} value={draft.user_name ?? ''} onChange={e => setDraft({...draft, user_name:e.target.value})}/></label>
        <label>로봇 이름<input required maxLength={80} value={draft.robot_name ?? ''} onChange={e => setDraft({...draft, robot_name:e.target.value})}/></label>
        <label htmlFor="profile-persona">답변 말투</label><textarea id="profile-persona" required rows={3} maxLength={2000}
          value={draft.persona ?? ''} onChange={e => setDraft({...draft, persona:e.target.value})}/>
        {error && <div role="alert" className="error"><p>{error}</p><button type="button" onClick={() => { setError(''); profile.reload(); }}>최신 프로필 불러오기</button></div>}
        <div className="row end"><button type="button" disabled={busy} onClick={() => setOpen(false)}>취소</button>
          <button className="primary" disabled={busy || !draft.user_name?.trim() || !draft.robot_name?.trim() || !draft.persona?.trim()}>{busy ? '저장 중…' : '저장'}</button></div>
      </form>}
    </Modal>}
  </>;
}
