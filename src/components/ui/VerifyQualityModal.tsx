import React, { useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { useAppcc } from '../../context/AppccContext';
import { AppccRecord } from '../../types/appcc';

interface VerifyQualityModalProps {
  record: AppccRecord | null;
  onClose: () => void;
}

export const VerifyQualityModal: React.FC<VerifyQualityModalProps> = ({ record, onClose }) => {
  const { db, session, verifyRecordCalidad, notify } = useAppcc();
  const calidadWorkers = db.workers.filter(
    (w) => w.activo && (w.deptos.includes('resp_calidad') || w.deptos.includes('direccion')),
  );
  const [nombre, setNombre] = useState(
    calidadWorkers.find((w) => w.nombre === session?.operario)?.nombre || calidadWorkers[0]?.nombre || '',
  );
  const [pin, setPin] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!record) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!record) return;
    setSubmitting(true);
    try {
      await verifyRecordCalidad(record.id, nombre, pin, note);
      onClose();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al verificar', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
      <div className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-5">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#7C2D50]" />
            <div>
              <h3 className="text-base font-semibold text-zinc-900">2ª Firma · Verificación de Calidad</h3>
              <p className="text-xs text-zinc-500">
                {record.fecha} · {String(record.punto || record.zona || record.producto || record.titulo || record.type)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-stone-100"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs text-zinc-600 mb-4">
          Avala la revisión del registro sin modificar los valores originales tomados en planta.
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Responsable Calidad / Dirección
            </label>
            <select
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              required
              className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm text-zinc-900 focus:border-[#7C2D50] focus:outline-none"
            >
              {calidadWorkers.map((w) => (
                <option key={w.id} value={w.nombre}>
                  {w.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">PIN personal</label>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              required
              placeholder="••••"
              className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm font-mono tracking-widest focus:border-[#7C2D50] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">Nota de verificación (opcional)</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ej. Lectura validada en revisión semanal"
              className="w-full h-10 rounded-lg border border-stone-300 bg-white px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="touch-press h-11 rounded-xl border border-stone-300 px-4 text-sm font-medium text-zinc-700 hover:bg-stone-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="touch-press h-11 rounded-xl bg-[#7C2D50] px-5 text-sm font-semibold text-white hover:bg-[#642340] disabled:opacity-50"
            >
              {submitting ? 'Firmando…' : 'Firmar verificación'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
