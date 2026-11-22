import { useEffect, useState } from 'react';
import { useResource } from '../../api';
import type { Task } from '../../mobile-types';

export function useTasks() {
  const resource = useResource<Task[]>('tasks');
  const [previous, setPrevious] = useState<Task[] | null>(null);
  useEffect(() => { if (resource.data) setPrevious(resource.data); }, [resource.data]);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => {
      setNow(new Date());
      if (document.visibilityState === 'visible') resource.reload();
    };
    const timer = window.setInterval(refresh, 5000);
    window.addEventListener('mindmate:tasks-changed', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('mindmate:tasks-changed', refresh); };
  }, [resource.reload]);
  // Keep the last list while polling, so a loading gap cannot look like task deletion.
  return { resource: { ...resource, data: resource.data ?? (resource.loading ? previous : null) }, now };
}
