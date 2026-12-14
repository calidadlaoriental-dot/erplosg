import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAppcc } from '../../context/AppccContext';
import { makeLote, previewOtBomConsumption, RolePolicy, todayStr } from '../../services/domain';
import { AppccRecord } from '../../types/appcc';
import { SignOffBlock } from '../ui/SignOffBlock';
import { VerifyQualityModal } from '../ui/VerifyQualityModal';
import { LotLabelData, LotLabelModal } from '../ui/LotLabelModal';

export const OrdenesTrabajoModule: React.FC = () => {
  const { db, session, addRecord, updateRecord, notify } = useAppcc();
  const canCreate = RolePolicy.canCreateOt(session);
  const canClose = RolePolicy.canCloseOt(session);
  const canVerify = RolePolicy.canVerifyAppcc(session);

  const activeRecetas = useMemo(() => db.recetas.filter((r) => r.activo), [db.recetas]);

  // Open OT state
  const [titulo, setTitulo] = useState('');
  const [producto, setProducto] = useState(activeRecetas[0]?.producto || '');
  const [cantidad, setCantidad] = useState('40');
  const [ud, setUd] = useState<'ud' | 'kg'>('ud');
  const [fecha, setFecha] = useState(todayStr());
  const [obsOpen, setObsOpen] = useState('');
  const [creating, setCreating] = useState(false);

  // Close OT drawer state
  const [closingOt, setClosingOt] = useState<AppccRecord | null>(null);
  const [cantidadReal, setCantidadReal] = useState('');
  const [closeUd, setCloseUd] = useState<'ud' | 'kg'>('ud');
  const [closeLote, setCloseLote] = useState('');
  const [closeObs, setCloseObs] = useState('');
  const [signOperario, setSignOperario] = useState(session?.operario || '');
  const [signPin, setSignPin] = useState('');
  const [closing, setClosing] = useState(false);

  // Verification, labels & search
  const [search, setSearch] = useState('');
  const [verifyTarget, setVerifyTarget] = useState<AppccRecord | null>(null);
  const [labelData, setLabelData] = useState<LotLabelData | null>(null);
  const [lastClosedLabel, setLastClosedLabel] = useState<LotLabelData | null>(null);

  const otsAbiertas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.records
      .filter((r) => r.type === 'ot' && r.estado !== 'Cerrada')
      .filter((r) =>
        !q
          ? true
          : `${r.titulo || ''} ${r.producto || ''} ${r.fecha}`.toLowerCase().includes(q),
      );
  }, [db.records, search]);

  const otsCerradas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.records
      .filter((r) => r.type === 'ot_cierre')
      .filter((r) =>
        !q
          ? true
          : `${r.titulo || ''} ${r.producto || ''} ${r.lote || ''} ${r.fecha}`
              .toLowerCase()
              .includes(q),
      )
      .slice(0, 60);
  }, [db.records, search]);

  const bomPreview = useMemo(() => {
    if (!closingOt) return null;
    const q = Number(cantidadReal);
    if (!q || q <= 0) return null;
    return previewOtBomConsumption(
      db.recetas,
      db.records,
      String(closingOt.producto || ''),
      q,
      closeUd,
    );
  }, [cantidadReal, closeUd, closingOt, db.recetas, db.records]);

  async function handleCreateOt(e: React.FormEvent) {
    e.preventDefault();
    if (!canCreate) {
      notify('Solo Resp. Producción o Dirección pueden abrir órdenes de trabajo.', 'warn');
      return;
    }
    const q = Number(cantidad);
    if (!producto.trim() || !q || q <= 0) {
      notify('Indica el producto y una cantidad prevista válida.', 'error');
      return;
    }
    setCreating(true);
    try {
      await addRecord('ot', {
        fecha,
        titulo: titulo.trim() || `Producción ${producto.trim()}`,
        producto: producto.trim(),
        cantidad: q,
        ud,
        estado: 'Pendiente',
        obs: obsOpen.trim(),
      });
      notify(`Orden de trabajo abierta: ${producto.trim()} (${q} ${ud})`);
      setTitulo('');
      setObsOpen('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'No se pudo abrir la OT', 'error');
    } finally {
      setCreating(false);
    }
  }

  function startClosingOt(ot: AppccRecord) {
    const prod = String(ot.producto || '');
    const rec = db.recetas.find((r) => r.producto.toLowerCase() === prod.toLowerCase());
    setClosingOt(ot);
    setCantidadReal(String(ot.cantidad ?? ''));
    setCloseUd((String(ot.ud || 'ud').toLowerCase() === 'kg' ? 'kg' : 'ud') as 'ud' | 'kg');
    setCloseLote(makeLote(rec?.siglas || prod));
    setCloseObs('');
    setSignOperario(session?.operario || '');
    setSignPin('');
  }

  async function handleCloseOt(e: React.FormEvent) {
    e.preventDefault();
    if (!closingOt) return;
    if (!canClose) {
      notify('Perfil sin permiso para cerrar órdenes de trabajo.', 'warn');
      return;
    }
    const realNum = Number(cantidadReal);
    if (!realNum || realNum <= 0) {
      notify('Introduce la cantidad real fabricada.', 'error');
      return;
    }
    if (!closeLote.trim()) {
      notify('El lote de producto terminado es obligatorio.', 'error');
      return;
    }

    setClosing(true);
    try {
      const prodStr = String(closingOt.producto || '');
      const recMatch = db.recetas.find((r) => r.producto.toLowerCase() === prodStr.toLowerCase());
      const cleanLote = closeLote.trim().toUpperCase();
      const today = todayStr();

      await addRecord(
        'ot_cierre',
        {
          fecha: today,
          otId: closingOt.id,
          titulo: closingOt.titulo,
          producto: closingOt.producto,
          cantidadPrevista: closingOt.cantidad,
          cantidadReal: realNum,
          ud: closeUd,
          lote: cleanLote,
          alergenos: recMatch?.alergenos || [],
          estado: 'Cerrada',
          obs: closeObs.trim(),
        },
        {
          signOffOperario: signOperario,
          signOffPin: signPin,
        },
      );
      await updateRecord(closingOt.id, { estado: 'Cerrada' });
      setLastClosedLabel({
        titulo: 'Etiqueta de lote OT cerrada',
        producto: prodStr,
        lote: cleanLote,
        fechaElaboracion: today,
        cantidad: `${realNum} ${closeUd}`,
        instalacion: session?.instalacionName,
        operario: signOperario || session?.operario,
        alergenos: recMatch?.alergenos || [],
        notas: closeObs.trim() || undefined,
        tipo: 'pt',
      });
      notify(`OT cerrada: +${realNum} ${closeUd} de ${prodStr} y consumo BOM descontado.`);
      setClosingOt(null);
      setSignPin('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al cerrar la OT', 'error');
    } finally {
      setClosing(false);
    }
  }

  return (
    <div className="space-y-6">
      {canCreate && (
        <form onSubmit={handleCreateOt} className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-stone-200">
            <div>
              <h3 className="text-base font-bold text-zinc-900">Nueva orden de trabajo</h3>
              <p className="text-xs text-zinc-500">
                Planifica hornadas o amasados para el turno. Al cerrarse en obrador se suma el PT y se descuenta el BOM MP.
              </p>
            </div>
            <ClipboardList className="h-5 w-5 text-[#7C2D50]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Producto / Receta</label>
              <select
                value={producto}
                onChange={(e) => setProducto(e.target.value)}
                required
                className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm text-zinc-900 focus:border-[#7C2D50] focus:outline-none"
              >
                {activeRecetas.map((r) => (
                  <option key={r.id} value={r.producto}>
                    {r.producto} ({r.siglas})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Título / Referencia</label>
              <input
                type="text"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ej. Hornada tarde"
                className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Previsto</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                required
                value={cantidad}
                onChange={(e) => setCantidad(e.target.value)}
                className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm font-mono tabular-nums focus:border-[#7C2D50] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-1">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Ud</label>
              <select
                value={ud}
                onChange={(e) => setUd(e.target.value as 'ud' | 'kg')}
                className="w-full h-11 rounded-lg border border-stone-300 bg-white px-2 text-sm focus:border-[#7C2D50] focus:outline-none"
              >
                <option value="ud">ud</option>
                <option value="kg">kg</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Fecha</label>
              <input
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm font-mono tabular-nums focus:border-[#7C2D50] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <input
              type="text"
              value={obsOpen}
              onChange={(e) => setObsOpen(e.target.value)}
              placeholder="Notas para obrador (ej. destino Tienda Ferraz, formato especial…)"
              className="flex-1 h-10 rounded-lg border border-stone-300 bg-white px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
            />
            <button
              type="submit"
              disabled={creating}
              className="h-10 inline-flex items-center justify-center gap-2 rounded-lg bg-[#7C2D50] px-5 text-sm font-semibold text-white hover:bg-[#642340] disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {creating ? 'Abriendo…' : 'Abrir orden de trabajo'}
            </button>
          </div>
        </form>
      )}

      {/* Search bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-sm font-semibold text-zinc-800">
          Órdenes activas ({otsAbiertas.length}) · Cierres registrados ({otsCerradas.length})
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-2.5" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar producto, título o lote…"
            className="w-full h-9 rounded-lg border border-stone-200 bg-white pl-9 pr-3 text-xs focus:border-[#7C2D50] focus:outline-none"
          />
        </div>
      </div>

      {lastClosedLabel && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-emerald-950">
            <span className="font-bold">Último lote cerrado:</span> {lastClosedLabel.producto} ·{' '}
            <span className="font-mono font-bold">{lastClosedLabel.lote}</span> ({lastClosedLabel.cantidad})
          </div>
          <button
            type="button"
            onClick={() => setLabelData(lastClosedLabel)}
            className="touch-compact inline-flex items-center gap-1.5 rounded-lg bg-[#7C2D50] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#642340]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Imprimir etiqueta lote</span>
          </button>
        </div>
      )}

      {/* Close OT Drawer / Card */}
      {closingOt && (
        <form onSubmit={handleCloseOt} className="rounded-xl border-2 border-[#7C2D50] bg-white p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-stone-200">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-[#7C2D50]">
                Cierre de orden de trabajo
              </span>
              <h4 className="text-base font-bold text-zinc-900">
                {String(closingOt.producto)} — {String(closingOt.titulo || '')}
              </h4>
              <p className="text-xs text-zinc-500">
                Previsto: <span className="font-mono font-semibold">{String(closingOt.cantidad)} {String(closingOt.ud || 'ud')}</span> · Abierta por {closingOt.registradoPor}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setClosingOt(null)}
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-stone-100"
              aria-label="Cancelar cierre"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Cantidad real fabricada <span className="text-rose-600">*</span>
              </label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                required
                value={cantidadReal}
                onChange={(e) => setCantidadReal(e.target.value)}
                className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm font-mono font-bold tabular-nums focus:border-[#7C2D50] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Unidad</label>
              <select
                value={closeUd}
                onChange={(e) => setCloseUd(e.target.value as 'ud' | 'kg')}
                className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
              >
                <option value="ud">ud</option>
                <option value="kg">kg</option>
              </select>
            </div>

            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Lote PT generado <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={closeLote}
                onChange={(e) => setCloseLote(e.target.value)}
                className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm font-mono uppercase focus:border-[#7C2D50] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Merma / nota</label>
              <input
                type="text"
                value={closeObs}
                onChange={(e) => setCloseObs(e.target.value)}
                placeholder="Ej. 2 uds rotas en desmolde"
                className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
              />
            </div>
          </div>

          {bomPreview && (
            <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-600">
                  Previsión descuento BOM materia prima ({bomPreview.kgMasa.toFixed(2)} kg masa equiv.)
                </span>
                {!bomPreview.receta && (
                  <span className="text-xs text-amber-700">Sin receta asociada: solo sumará PT</span>
                )}
              </div>
              {bomPreview.lines.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-zinc-500 border-b border-stone-200">
                      <tr>
                        <th className="py-1.5 pr-3">Ingrediente MP</th>
                        <th className="py-1.5 px-3 text-right">Consumo</th>
                        <th className="py-1.5 px-3 text-right">Stock actual</th>
                        <th className="py-1.5 pl-3 text-right">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200">
                      {bomPreview.lines.map((ln) => (
                        <tr key={ln.nombre}>
                          <td className="py-1.5 pr-3 font-medium text-zinc-800">{ln.nombre}</td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums text-zinc-700">
                            −{ln.cantidad.toFixed(2)} {ln.ud}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums text-zinc-700">
                            {ln.stockActual.toFixed(2)} {ln.ud}
                          </td>
                          <td className="py-1.5 pl-3 text-right">
                            {ln.insuficiente ? (
                              <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                                <AlertTriangle className="h-3 w-3" /> Saldo bajo
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                                <CheckCircle2 className="h-3 w-3" /> Disponible
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <SignOffBlock
            operario={signOperario}
            onOperarioChange={setSignOperario}
            pin={signPin}
            onPinChange={setSignPin}
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setClosingOt(null)}
              className="h-10 rounded-lg border border-stone-300 px-4 text-sm font-medium text-zinc-700 hover:bg-stone-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={closing}
              className="h-10 rounded-lg bg-[#7C2D50] px-5 text-sm font-semibold text-white hover:bg-[#642340] disabled:opacity-50"
            >
              {closing ? 'Cerrando OT…' : 'Confirmar cierre y actualizar stock'}
            </button>
          </div>
        </form>
      )}

      {/* Open OTs */}
      <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
          <h4 className="text-sm font-semibold text-zinc-900">Órdenes abiertas en curso</h4>
          <span className="text-xs font-mono text-zinc-500">{otsAbiertas.length} pendientes</span>
        </div>
        <div className="divide-y divide-stone-200">
          {otsAbiertas.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-zinc-500">
              No hay órdenes abiertas pendientes de fabricación.
            </div>
          ) : (
            otsAbiertas.map((ot) => (
              <div
                key={ot.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-stone-50/60"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs text-zinc-500 mb-0.5">
                    <span className="font-mono tabular-nums">{ot.fecha}</span>
                    <span>·</span>
                    <span className="font-semibold text-amber-700">{String(ot.estado || 'Pendiente')}</span>
                    <span>·</span>
                    <span>{ot.registradoPor}</span>
                  </div>
                  <div className="text-sm font-bold text-zinc-900">
                    {String(ot.producto)} — <span className="font-normal text-zinc-600">{String(ot.titulo || '')}</span>
                  </div>
                  {Boolean(ot.obs) && <div className="text-xs text-zinc-500 mt-0.5">{String(ot.obs)}</div>}
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="text-xs text-zinc-500">Previsto</div>
                    <div className="text-sm font-mono font-bold tabular-nums text-zinc-900">
                      {String(ot.cantidad)} {String(ot.ud || 'ud')}
                    </div>
                  </div>
                  {canClose && (
                    <button
                      type="button"
                      onClick={() => startClosingOt(ot)}
                      className="h-10 rounded-lg bg-[#7C2D50] px-4 text-xs font-semibold text-white hover:bg-[#642340]"
                    >
                      Cerrar OT
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Closed OTs */}
      <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
          <h4 className="text-sm font-semibold text-zinc-900">Historial de cierres y lotes fabricados</h4>
          {canVerify && (
            <span className="inline-flex items-center gap-1 text-xs text-zinc-500">
              <ShieldCheck className="h-3.5 w-3.5 text-[#7C2D50]" /> Verificación Calidad
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-stone-50 text-xs font-semibold text-zinc-500 border-b border-stone-200">
              <tr>
                <th className="px-4 py-2.5">Fecha</th>
                <th className="px-4 py-2.5">Producto</th>
                <th className="px-4 py-2.5">Lote PT</th>
                <th className="px-4 py-2.5 text-right">Prev. / Real</th>
                <th className="px-4 py-2.5">Firmas</th>
                <th className="px-4 py-2.5 text-right">Etiqueta / Calidad</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {otsCerradas.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-zinc-500">
                    Sin cierres de OT registrados.
                  </td>
                </tr>
              ) : (
                otsCerradas.map((r) => {
                  const recMatch = db.recetas.find(
                    (rec) => rec.producto.toLowerCase() === String(r.producto || '').toLowerCase(),
                  );
                  const alergs = Array.isArray(r.alergenos)
                    ? (r.alergenos as string[])
                    : recMatch?.alergenos || [];
                  return (
                    <tr key={r.id} className="hover:bg-stone-50/70">
                      <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-zinc-600">{r.fecha}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-zinc-900">{String(r.producto || '—')}</div>
                        {Boolean(r.obs) && <div className="text-xs text-zinc-500">{String(r.obs)}</div>}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold text-zinc-800">{String(r.lote || '—')}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-900">
                        <span className="text-zinc-400">{String(r.cantidadPrevista ?? '—')} / </span>
                        <span className="font-bold">
                          {String(r.cantidadReal ?? '—')} {String(r.ud || 'ud')}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-zinc-600">
                        <div>Op: {r.firmadoPor || r.registradoPor}</div>
                        {r.verified || r.firmaCalidadOk ? (
                          <div className="text-emerald-700 font-medium">
                            Cal: {r.firmaCalidadPor || r.verifiedBy}
                          </div>
                        ) : (
                          <div className="text-amber-700">Pendiente 2ª firma</div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              setLabelData({
                                titulo: 'Etiqueta de lote OT cerrada',
                                producto: String(r.producto || 'Producto'),
                                lote: String(r.lote || '—'),
                                fechaElaboracion: r.fecha,
                                cantidad: `${String(r.cantidadReal ?? '—')} ${String(r.ud || 'ud')}`,
                                instalacion: r.instalacionName,
                                operario: r.firmadoPor || r.registradoPor,
                                alergenos: alergs,
                                notas: r.obs ? String(r.obs) : undefined,
                                tipo: 'pt',
                              })
                            }
                            className="touch-compact inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-zinc-700 hover:bg-stone-50"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            <span>Etiqueta</span>
                          </button>
                          {canVerify && !(r.verified || r.firmaCalidadOk) && (
                            <button
                              type="button"
                              onClick={() => setVerifyTarget(r)}
                              className="touch-compact rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#7C2D50] hover:bg-[#FDF2F6]"
                            >
                              Firmar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <VerifyQualityModal record={verifyTarget} onClose={() => setVerifyTarget(null)} />
      <LotLabelModal label={labelData} onClose={() => setLabelData(null)} />
    </div>
  );
};
