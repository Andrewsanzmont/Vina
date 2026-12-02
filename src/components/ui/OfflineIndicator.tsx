import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 lg:bottom-4 left-4 z-50 flex items-center gap-gutter-xs rounded-lg border border-light-warning bg-light-warning-container text-light-on-warning-container px-gutter-sm py-gutter-xs font-label text-label-md"
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>Sin conexión · Solo lectura local</span>
    </div>
  );
};
