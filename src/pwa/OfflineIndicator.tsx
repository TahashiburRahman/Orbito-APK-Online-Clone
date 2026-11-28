import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from './useOnlineStatus.ts';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="wood-panel pointer-events-none fixed top-16 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[#E8C8A0]/15 px-3.5 py-1.5 text-xs font-medium text-[#FAF3EA] shadow-lg">
      <WifiOff className="h-3.5 w-3.5 text-[#DDA35D]" />
      <span>Offline Mode</span>
    </div>
  );
};
