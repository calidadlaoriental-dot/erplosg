import React from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { canInstall, isInstalled, promptInstall } = usePWAInstall();

  if (isInstalled || !canInstall) return null;

  return (
    <button
      type="button"
      onClick={() => void promptInstall()}
      className={
        compact
          ? 'touch-compact inline-flex items-center gap-1.5 rounded-xl border border-[#7C2D50]/30 bg-[#FDF2F6] px-3 py-2 text-xs font-semibold text-[#7C2D50] hover:bg-[#fae6ee]'
          : 'touch-press w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#7C2D50]/30 bg-[#FDF2F6] px-3.5 text-xs font-semibold text-[#7C2D50] hover:bg-[#fae6ee]'
      }
      title="Instalar en tablet o dispositivo como aplicación nativa"
    >
      <Download className="h-4 w-4 shrink-0" />
      <span>Instalar App en dispositivo</span>
    </button>
  );
};
