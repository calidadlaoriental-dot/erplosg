import React from 'react';
import { WifiOff, UploadCloud } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC<{ pendingCount?: number }> = ({ pendingCount = 0 }) => {
  const online = useOnlineStatus();

  if (online && pendingCount === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`no-print flex items-center justify-between gap-3 border-b px-4 py-2 text-xs font-medium ${
        !online
          ? 'border-amber-200 bg-amber-50 text-amber-950'
          : 'border-stone-200 bg-stone-50 text-zinc-700'
      }`}
    >
      <div className="flex items-center gap-2">
        {!online ? (
          <WifiOff className="h-4 w-4 text-amber-700 shrink-0" />
        ) : (
          <UploadCloud className="h-4 w-4 text-[#7C2D50] shrink-0" />
        )}
        <span>
          {!online
            ? 'Sin conexión a internet — los registros se guardan localmente y se subirán automáticamente al volver la red.'
            : `Sincronizando ${pendingCount} registro(s) guardado(s) sin conexión…`}
        </span>
      </div>
      {pendingCount > 0 && (
        <span className="font-mono font-semibold tabular-nums shrink-0">
          {pendingCount} pendiente(s)
        </span>
      )}
    </div>
  );
};
