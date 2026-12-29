import { UpdateToast } from '@ge/ui';
import { useRegisterSW } from 'virtual:pwa-register/react';

export function PwaUpdatePrompt() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();
  if (!needRefresh) return null;
  return <UpdateToast onReload={() => void updateServiceWorker(true)} />;
}
