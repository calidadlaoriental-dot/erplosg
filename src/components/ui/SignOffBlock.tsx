import React from 'react';
import { KeyRound } from 'lucide-react';
import { useAppcc } from '../../context/AppccContext';

interface SignOffBlockProps {
  operario: string;
  onOperarioChange: (val: string) => void;
  pin: string;
  onPinChange: (val: string) => void;
  title?: string;
}

export const SignOffBlock: React.FC<SignOffBlockProps> = ({
  operario,
  onOperarioChange,
  pin,
  onPinChange,
  title = '1ª Firma · Operario responsable',
}) => {
  const { db } = useAppcc();
  const activeWorkers = db.workers.filter((w) => w.activo);

  return (
    <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-700 mb-2">
        <KeyRound className="h-3.5 w-3.5 text-[#7C2D50]" />
        <span>{title}</span>
      </div>
      <p className="text-xs text-zinc-500 mb-3">
        Confirma con tu PIN personal confidencial que los datos han sido tomados y verificados en planta.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-zinc-700 mb-1">
            Operario <span className="text-rose-600">*</span>
          </label>
          <select
            value={operario}
            onChange={(e) => onOperarioChange(e.target.value)}
            required
            className="w-full h-12 rounded-xl border border-stone-300 bg-white px-3 text-sm text-zinc-900 focus:border-[#7C2D50] focus:outline-none"
          >
            <option value="">— Seleccionar operario —</option>
            {activeWorkers.map((w) => (
              <option key={w.id} value={w.nombre}>
                {w.nombre}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-zinc-700 mb-1">
            PIN personal <span className="text-rose-600">*</span>
          </label>
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={pin}
            onChange={(e) => onPinChange(e.target.value.replace(/\D/g, ''))}
            required
            placeholder="••••"
            className="w-full h-12 rounded-xl border border-stone-300 bg-white px-3 text-base font-mono tracking-widest text-zinc-900 focus:border-[#7C2D50] focus:outline-none"
          />
        </div>
      </div>
    </div>
  );
};
