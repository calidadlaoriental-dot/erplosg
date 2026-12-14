import React from 'react';
import { Printer, ShieldCheck, X } from 'lucide-react';

export interface LotLabelData {
  titulo?: string;
  producto: string;
  lote: string;
  fechaElaboracion: string;
  fechaCaducidad?: string;
  cantidad?: string;
  instalacion?: string;
  operario?: string;
  alergenos?: string[];
  notas?: string;
  tipo?: 'pt' | 'mp';
}

interface LotLabelModalProps {
  label: LotLabelData | null;
  onClose: () => void;
}

export const LotLabelModal: React.FC<LotLabelModalProps> = ({ label, onClose }) => {
  if (!label) return null;

  const handlePrint = () => {
    document.body.classList.add('printing-lot-label');
    const cleanup = () => {
      document.body.classList.remove('printing-lot-label');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1500);
  };

  const alergenosText =
    label.alergenos && label.alergenos.length > 0
      ? label.alergenos.join(', ')
      : 'Sin alérgenos declarados adicionales';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-5 space-y-4"
      >
        <div className="no-print flex items-center justify-between gap-2 pb-3 border-b border-stone-200">
          <div>
            <h4 className="text-base font-bold text-zinc-900">
              {label.titulo || 'Etiqueta identificativa de lote'}
            </h4>
            <p className="text-xs text-zinc-500">
              Formato limpio listo para impresora térmica o A4 sin códigos QR.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="touch-compact h-9 w-9 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-stone-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Printable Label Surface (strictly NO QR/barcode) */}
        <div className="print-label-sheet rounded-xl border-2 border-zinc-900 bg-white p-4 space-y-3 text-zinc-950">
          <div className="flex items-start justify-between gap-2 border-b border-zinc-300 pb-2">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-600">
                Pastelería La Oriental · Obrador Ventilla
              </div>
              <div className="text-base font-extrabold leading-tight mt-0.5">{label.producto}</div>
            </div>
            <div className="inline-flex items-center gap-1 rounded-md border-2 border-zinc-900 px-2 py-1 text-[11px] font-black uppercase tracking-wide shrink-0">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>SIN GLUTEN</span>
            </div>
          </div>

          <div className="rounded-lg border border-zinc-300 bg-stone-50 px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
              {label.tipo === 'mp' ? 'Lote proveedor / entrada' : 'Lote de producción'}
            </div>
            <div className="font-mono text-lg font-extrabold tracking-wide tabular-nums text-zinc-950">
              {label.lote || 'SIN LOTE'}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-lg border border-zinc-200 p-2">
              <div className="text-[10px] uppercase font-semibold text-zinc-500">
                {label.tipo === 'mp' ? 'Fecha recepción' : 'Fecha elaboración'}
              </div>
              <div className="font-mono font-bold tabular-nums mt-0.5">{label.fechaElaboracion}</div>
            </div>
            <div className="rounded-lg border border-zinc-200 p-2">
              <div className="text-[10px] uppercase font-semibold text-zinc-500">
                {label.fechaCaducidad ? 'Caducidad / Consumo pref.' : 'Cantidad / Peso'}
              </div>
              <div className="font-mono font-bold tabular-nums mt-0.5">
                {label.fechaCaducidad || label.cantidad || '—'}
              </div>
            </div>
          </div>

          {(label.fechaCaducidad && label.cantidad) || label.instalacion || label.operario ? (
            <div className="grid grid-cols-2 gap-2 text-xs text-zinc-700">
              {label.fechaCaducidad && label.cantidad && (
                <div>
                  <span className="font-semibold">Cantidad:</span> {label.cantidad}
                </div>
              )}
              {label.instalacion && (
                <div>
                  <span className="font-semibold">Sede:</span> {label.instalacion}
                </div>
              )}
              {label.operario && (
                <div>
                  <span className="font-semibold">Resp.:</span> {label.operario}
                </div>
              )}
            </div>
          ) : null}

          <div className="border-t border-zinc-300 pt-2 text-xs">
            <span className="font-bold uppercase text-[10px] tracking-wider text-zinc-600 block">
              Declaración de alérgenos (exento de gluten &lt; 20 ppm)
            </span>
            <p className="font-semibold text-zinc-900 mt-0.5">{alergenosText}</p>
            {label.notas && <p className="text-[11px] text-zinc-600 mt-1">{label.notas}</p>}
          </div>
        </div>

        <div className="no-print flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="touch-press h-11 rounded-xl border border-stone-300 px-4 text-sm font-medium text-zinc-700 hover:bg-stone-50"
          >
            Cerrar
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="touch-press h-11 inline-flex items-center gap-2 rounded-xl bg-[#7C2D50] px-5 text-sm font-semibold text-white hover:bg-[#642340]"
          >
            <Printer className="h-4 w-4" />
            <span>Imprimir etiqueta</span>
          </button>
        </div>
      </div>
    </div>
  );
};
