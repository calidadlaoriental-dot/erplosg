import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  CalendarClock,
  CheckCircle2,
  Package,
  Search,
  ShieldAlert,
  Store,
  Trash2,
} from 'lucide-react';
import { useAppcc } from '../../context/AppccContext';
import {
  computeStockSummary,
  inventoryByExpiry,
  RolePolicy,
  stockBalanceForProduct,
  todayStr,
} from '../../services/domain';
import { SignOffBlock } from '../ui/SignOffBlock';

type StockMode = 'stock' | 'stock_min' | 'stock_seg' | 'caducidades' | 'inv_tienda' | 'mermas';

export const StockModule: React.FC<{ mode: StockMode }> = ({ mode }) => {
  const { db, session, addRecord, notify } = useAppcc();
  const readOnly = RolePolicy.isReadOnlyForModule(mode, session);

  const [search, setSearch] = useState('');
  const [stockTab, setStockTab] = useState<'all' | 'mp' | 'pt' | 'bajo'>('all');
  const [expiryFilter, setExpiryFilter] = useState<'all' | 'caducado' | 'proximo' | 'ok' | 'sin_fecha'>('all');

  // Stock manual movement form
  const [movProducto, setMovProducto] = useState('');
  const [movSentido, setMovSentido] = useState<'in' | 'out'>('in');
  const [movCantidad, setMovCantidad] = useState('');
  const [movUd, setMovUd] = useState('kg');
  const [movClase, setMovClase] = useState<'mp' | 'pt'>('mp');
  const [movLote, setMovLote] = useState('');
  const [movNota, setMovNota] = useState('');

  // Threshold form (stock_min / stock_seg)
  const [threshProd, setThreshProd] = useState('');
  const [threshVal, setThreshVal] = useState('');
  const [threshUd, setThreshUd] = useState('kg');

  // Tienda inventory / Mermas form
  const [tiendaProd, setTiendaProd] = useState('');
  const [tiendaQty, setTiendaQty] = useState('');
  const [tiendaUd, setTiendaUd] = useState('ud');
  const [tiendaLote, setTiendaLote] = useState('');
  const [tiendaMotivo, setTiendaMotivo] = useState('Rotura / defecto');
  const [tiendaObs, setTiendaObs] = useState('');
  const [signOperario, setSignOperario] = useState(session?.operario || '');
  const [signPin, setSignPin] = useState('');
  const [saving, setSaving] = useState(false);

  const summaryRows = useMemo(() => computeStockSummary(db.records), [db.records]);

  const minMap = useMemo(() => {
    const map = new Map<string, { minimo: number; ud: string }>();
    for (const r of db.records) {
      if (r.type !== 'stock_min') continue;
      const k = String(r.producto || '').trim().toLowerCase();
      if (!k || map.has(k)) continue;
      map.set(k, { minimo: Number(r.minimo ?? 0), ud: String(r.ud || 'kg') });
    }
    return map;
  }, [db.records]);

  const segMap = useMemo(() => {
    const map = new Map<string, { seguridad: number; ud: string }>();
    for (const r of db.records) {
      if (r.type !== 'stock_seg') continue;
      const k = String(r.producto || '').trim().toLowerCase();
      if (!k || map.has(k)) continue;
      map.set(k, { seguridad: Number(r.seguridad ?? 0), ud: String(r.ud || 'kg') });
    }
    return map;
  }, [db.records]);

  const filteredStock = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summaryRows.filter((row) => {
      if (q && !row.producto.toLowerCase().includes(q)) return false;
      if (stockTab === 'mp' && row.clase !== 'mp') return false;
      if (stockTab === 'pt' && row.clase !== 'pt') return false;
      if (stockTab === 'bajo') {
        const min = minMap.get(row.producto.toLowerCase())?.minimo ?? 0;
        const seg = segMap.get(row.producto.toLowerCase())?.seguridad ?? 0;
        const threshold = Math.max(min, seg);
        return threshold > 0 && row.balance <= threshold;
      }
      return true;
    });
  }, [minMap, search, segMap, stockTab, summaryRows]);

  const recentMovs = useMemo(
    () => db.records.filter((r) => r.type === 'stock_mov').slice(0, 40),
    [db.records],
  );

  const expiryData = useMemo(
    () => inventoryByExpiry(db.records, db.alertConfig.caducidadWarnDays || 7),
    [db.alertConfig.caducidadWarnDays, db.records],
  );

  const filteredExpiry = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expiryData.rows.filter((r) => {
      if (expiryFilter !== 'all' && r.status !== expiryFilter) return false;
      if (q && !`${r.producto} ${r.lote}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [expiryData.rows, expiryFilter, search]);

  const knownProducts = useMemo(() => {
    const set = new Set<string>();
    for (const r of summaryRows) set.add(r.producto);
    for (const r of db.recetas) set.add(r.producto);
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [db.recetas, summaryRows]);

  async function handleAddManualMov(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    const qty = Number(movCantidad);
    if (!movProducto.trim() || !qty || qty <= 0) {
      notify('Indica producto y cantidad positiva.', 'error');
      return;
    }
    setSaving(true);
    try {
      await addRecord(
        'stock_mov',
        {
          fecha: todayStr(),
          producto: movProducto.trim(),
          cantidad: qty,
          ud: movUd,
          sentido: movSentido,
          motivo: 'ajuste_manual',
          clase: movClase,
          lote: movLote.trim(),
          obs: movNota.trim(),
        },
        { skipAutoStock: true },
      );
      notify(`Movimiento registrado: ${movSentido === 'in' ? '+' : '-'}${qty} ${movUd} de ${movProducto.trim()}`);
      setMovCantidad('');
      setMovLote('');
      setMovNota('');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveThreshold(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    const val = Number(threshVal);
    if (!threshProd.trim() || Number.isNaN(val) || val < 0) {
      notify('Indica producto y valor de umbral válido.', 'error');
      return;
    }
    const isMin = mode === 'stock_min';
    setSaving(true);
    try {
      await addRecord(isMin ? 'stock_min' : 'stock_seg', {
        fecha: todayStr(),
        producto: threshProd.trim(),
        [isMin ? 'minimo' : 'seguridad']: val,
        ud: threshUd,
      });
      notify(`${isMin ? 'Stock mínimo' : 'Stock de seguridad'} fijado para ${threshProd.trim()}: ${val} ${threshUd}`);
      setThreshProd('');
      setThreshVal('');
    } finally {
      setSaving(false);
    }
  }

  async function handleTiendaSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    const qty = Number(tiendaQty);
    if (!tiendaProd.trim() || Number.isNaN(qty) || qty <= 0) {
      notify('Indica producto y cantidad válida.', 'error');
      return;
    }
    setSaving(true);
    try {
      await addRecord(
        mode === 'mermas' ? 'mermas' : 'inv_tienda',
        {
          fecha: todayStr(),
          producto: tiendaProd.trim(),
          cantidad: qty,
          ud: tiendaUd,
          lote: tiendaLote.trim(),
          motivo: mode === 'mermas' ? tiendaMotivo : 'recuento',
          obs: tiendaObs.trim(),
        },
        {
          signOffOperario: signOperario,
          signOffPin: signPin,
        },
      );
      notify(
        mode === 'mermas'
          ? `Merma registrada y descontada: ${qty} ${tiendaUd} de ${tiendaProd.trim()}`
          : `Inventario tienda guardado: ${tiendaProd.trim()} (${qty} ${tiendaUd})`,
      );
      setTiendaQty('');
      setTiendaLote('');
      setTiendaObs('');
      setSignPin('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al guardar', 'error');
    } finally {
      setSaving(false);
    }
  }

  // --- MODE: CADUCIDADES FEFO ---
  if (mode === 'caducidades') {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-stone-200 bg-white p-4">
            <div className="text-xs font-medium text-zinc-500">Total lotes activos</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-zinc-900">
              {expiryData.summary.total}
            </div>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
            <div className="text-xs font-medium text-rose-700">Caducados</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-rose-700">
              {expiryData.summary.caducados}
            </div>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
            <div className="text-xs font-medium text-amber-700">
              Próximos (≤ {db.alertConfig.caducidadWarnDays} d)
            </div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-700">
              {expiryData.summary.proximos}
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
            <div className="text-xs font-medium text-emerald-700">Vigentes</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700">
              {expiryData.summary.ok}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-stone-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', 'Todos'],
                  ['caducado', 'Caducados'],
                  ['proximo', 'Próximos'],
                  ['ok', 'Vigentes'],
                  ['sin_fecha', 'Sin fecha'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setExpiryFilter(k)}
                  className={`h-8 rounded-lg px-3 text-xs font-semibold transition-colors ${
                    expiryFilter === k
                      ? 'bg-[#7C2D50] text-white'
                      : 'bg-stone-100 text-zinc-700 hover:bg-stone-200'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="relative w-full md:w-64">
              <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-2.5" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar producto o lote…"
                className="w-full h-9 rounded-lg border border-stone-200 pl-9 pr-3 text-xs focus:border-[#7C2D50] focus:outline-none"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-50 text-xs font-semibold text-zinc-500 border-b border-stone-200">
                <tr>
                  <th className="px-4 py-2.5">Producto</th>
                  <th className="px-4 py-2.5">Lote</th>
                  <th className="px-4 py-2.5">Caducidad</th>
                  <th className="px-4 py-2.5">Entrada</th>
                  <th className="px-4 py-2.5 text-right">Cantidad</th>
                  <th className="px-4 py-2.5">Estado FEFO</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {filteredExpiry.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-zinc-500">
                      No hay lotes en esta categoría.
                    </td>
                  </tr>
                ) : (
                  filteredExpiry.map((r) => (
                    <tr key={r.id} className="hover:bg-stone-50/70">
                      <td className="px-4 py-2.5 font-medium text-zinc-900">{r.producto}</td>
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold text-zinc-800">{r.lote}</td>
                      <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-zinc-700">
                        {r.caducidad || '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-zinc-500">
                        {r.fechaEntrada || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-800">
                        {r.cantidad != null ? `${r.cantidad} kg` : '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            r.status === 'caducado'
                              ? 'text-rose-700'
                              : r.status === 'proximo'
                                ? 'text-amber-700'
                                : r.status === 'ok'
                                  ? 'text-emerald-700'
                                  : 'text-zinc-500'
                          }`}
                        >
                          <CalendarClock className="h-3.5 w-3.5" />
                          {r.statusLabel}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // --- MODE: STOCK MINIMO / SEGURIDAD ---
  if (mode === 'stock_min' || mode === 'stock_seg') {
    const isMin = mode === 'stock_min';
    const thresholdsList = db.records.filter((r) => r.type === mode);
    return (
      <div className="space-y-6">
        {!readOnly && (
          <form onSubmit={handleSaveThreshold} className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-bold text-zinc-900">
                  {isMin ? 'Configurar stock mínimo de reposición' : 'Configurar stock de seguridad'}
                </h3>
                <p className="text-xs text-zinc-500">
                  Define el umbral mínimo por ingrediente o producto terminado para detectar roturas a tiempo.
                </p>
              </div>
              <ShieldAlert className="h-5 w-5 text-[#7C2D50]" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
              <div className="sm:col-span-6">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Producto / Materia prima</label>
                <input
                  type="text"
                  list="stock-known-prods"
                  required
                  value={threshProd}
                  onChange={(e) => setThreshProd(e.target.value)}
                  placeholder="Ej. Harina de arroz"
                  className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
                />
                <datalist id="stock-known-prods">
                  {knownProducts.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  {isMin ? 'Mínimo' : 'Seguridad'}
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  required
                  value={threshVal}
                  onChange={(e) => setThreshVal(e.target.value)}
                  className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm font-mono tabular-nums focus:border-[#7C2D50] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Unidad</label>
                <select
                  value={threshUd}
                  onChange={(e) => setThreshUd(e.target.value)}
                  className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
                >
                  <option value="kg">kg</option>
                  <option value="ud">ud</option>
                  <option value="l">l</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full h-11 rounded-lg bg-[#7C2D50] px-4 text-sm font-semibold text-white hover:bg-[#642340]"
                >
                  Guardar
                </button>
              </div>
            </div>
          </form>
        )}

        <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stone-200">
            <h4 className="text-sm font-semibold text-zinc-900">
              {isMin ? 'Umbrales mínimos definidos' : 'Reservas de seguridad definidas'}
            </h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-50 text-xs font-semibold text-zinc-500 border-b border-stone-200">
                <tr>
                  <th className="px-4 py-2.5">Producto</th>
                  <th className="px-4 py-2.5 text-right">Stock actual</th>
                  <th className="px-4 py-2.5 text-right">{isMin ? 'Mínimo' : 'Seguridad'}</th>
                  <th className="px-4 py-2.5">Situación</th>
                  <th className="px-4 py-2.5">Fijado por</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {thresholdsList.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-sm text-zinc-500">
                      Sin umbrales configurados todavía.
                    </td>
                  </tr>
                ) : (
                  thresholdsList.map((r) => {
                    const prod = String(r.producto || '');
                    const cur = stockBalanceForProduct(db.records, prod);
                    const target = Number(isMin ? r.minimo : r.seguridad) || 0;
                    const low = cur <= target;
                    return (
                      <tr key={r.id} className="hover:bg-stone-50/70">
                        <td className="px-4 py-2.5 font-medium text-zinc-900">{prod}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-900">
                          {cur.toFixed(2)} {String(r.ud || 'kg')}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-zinc-700">
                          {target} {String(r.ud || 'kg')}
                        </td>
                        <td className="px-4 py-2.5">
                          {low ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
                              <AlertTriangle className="h-3.5 w-3.5" /> Reponer
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Cubierto
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-zinc-600">{r.registradoPor}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // --- MODE: INVENTARIO TIENDA / MERMAS ---
  if (mode === 'inv_tienda' || mode === 'mermas') {
    const isMerma = mode === 'mermas';
    const history = db.records.filter((r) => r.type === mode).slice(0, 60);
    return (
      <div className="space-y-6">
        {!readOnly && (
          <form onSubmit={handleTiendaSubmit} className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-bold text-zinc-900">
                  {isMerma ? 'Registro de mermas en tienda / obrador' : 'Inventario en punto de venta'}
                </h3>
                <p className="text-xs text-zinc-500">
                  {isMerma
                    ? 'Descuenta automáticamente del stock vivo y documenta el motivo de pérdida.'
                    : 'Recuento físico de existencias en tienda al inicio o cierre de turno.'}
                </p>
              </div>
              {isMerma ? (
                <Trash2 className="h-5 w-5 text-[#7C2D50]" />
              ) : (
                <Store className="h-5 w-5 text-[#7C2D50]" />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              <div className="sm:col-span-5">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Producto</label>
                <input
                  type="text"
                  list="tienda-known-prods"
                  required
                  value={tiendaProd}
                  onChange={(e) => setTiendaProd(e.target.value)}
                  placeholder="Ej. Croissant mantequilla sin gluten"
                  className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
                />
                <datalist id="tienda-known-prods">
                  {knownProducts.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Cantidad</label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  value={tiendaQty}
                  onChange={(e) => setTiendaQty(e.target.value)}
                  className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm font-mono tabular-nums focus:border-[#7C2D50] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Unidad</label>
                <select
                  value={tiendaUd}
                  onChange={(e) => setTiendaUd(e.target.value)}
                  className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
                >
                  <option value="ud">ud</option>
                  <option value="kg">kg</option>
                </select>
              </div>

              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Lote (opcional)</label>
                <input
                  type="text"
                  value={tiendaLote}
                  onChange={(e) => setTiendaLote(e.target.value)}
                  placeholder="Lote PT/MP"
                  className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm font-mono uppercase focus:border-[#7C2D50] focus:outline-none"
                />
              </div>
            </div>

            {isMerma && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Causa de la merma</label>
                  <select
                    value={tiendaMotivo}
                    onChange={(e) => setTiendaMotivo(e.target.value)}
                    className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
                  >
                    <option value="Caducidad">Caducidad vencida</option>
                    <option value="Rotura / defecto">Rotura / defecto visual</option>
                    <option value="Excedente fin de día">Excedente fin de día</option>
                    <option value="Incidencia frío">Incidencia cadena de frío</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Observaciones</label>
                  <input
                    type="text"
                    value={tiendaObs}
                    onChange={(e) => setTiendaObs(e.target.value)}
                    placeholder="Detalle adicional"
                    className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <SignOffBlock
              operario={signOperario}
              onOperarioChange={setSignOperario}
              pin={signPin}
              onPinChange={setSignPin}
            />

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="h-11 rounded-xl bg-[#7C2D50] px-6 text-sm font-semibold text-white hover:bg-[#642340] disabled:opacity-50"
              >
                {saving ? 'Guardando…' : isMerma ? 'Registrar merma' : 'Guardar inventario'}
              </button>
            </div>
          </form>
        )}

        <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stone-200">
            <h4 className="text-sm font-semibold text-zinc-900">
              {isMerma ? 'Historial de mermas' : 'Historial de recuentos en tienda'}
            </h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-50 text-xs font-semibold text-zinc-500 border-b border-stone-200">
                <tr>
                  <th className="px-4 py-2.5">Fecha</th>
                  <th className="px-4 py-2.5">Sede</th>
                  <th className="px-4 py-2.5">Producto</th>
                  <th className="px-4 py-2.5">Lote</th>
                  <th className="px-4 py-2.5 text-right">Cantidad</th>
                  <th className="px-4 py-2.5">Motivo / Obs</th>
                  <th className="px-4 py-2.5">Firma</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {history.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-sm text-zinc-500">
                      Sin registros todavía.
                    </td>
                  </tr>
                ) : (
                  history.map((r) => (
                    <tr key={r.id} className="hover:bg-stone-50/70">
                      <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-zinc-600">{r.fecha}</td>
                      <td className="px-4 py-2.5 text-zinc-700">{r.instalacionName || '—'}</td>
                      <td className="px-4 py-2.5 font-medium text-zinc-900">{String(r.producto || '—')}</td>
                      <td className="px-4 py-2.5 font-mono text-xs text-zinc-600">{String(r.lote || '—')}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-zinc-900">
                        {String(r.cantidad ?? r.kg ?? '—')} {String(r.ud || 'ud')}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-zinc-600">
                        {String(r.motivo || '—')} {r.obs ? `· ${String(r.obs)}` : ''}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-zinc-600">{r.firmadoPor || r.registradoPor}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // --- MODE: STOCK EN VIVO ---
  return (
    <div className="space-y-6">
      {/* Live balance table */}
      <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', `Todos (${summaryRows.length})`],
                ['mp', 'Materia prima'],
                ['pt', 'Producto terminado'],
                ['bajo', 'Bajo umbral'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStockTab(k)}
                className={`h-8 rounded-lg px-3 text-xs font-semibold transition-colors ${
                  stockTab === k
                    ? 'bg-[#7C2D50] text-white'
                    : 'bg-stone-100 text-zinc-700 hover:bg-stone-200'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="relative w-full md:w-64">
            <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-2.5" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar producto…"
              className="w-full h-9 rounded-lg border border-stone-200 pl-9 pr-3 text-xs focus:border-[#7C2D50] focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-stone-50 text-xs font-semibold text-zinc-500 border-b border-stone-200">
              <tr>
                <th className="px-4 py-2.5">Producto</th>
                <th className="px-4 py-2.5">Clase</th>
                <th className="px-4 py-2.5 text-right">Saldo actual</th>
                <th className="px-4 py-2.5 text-right">Mín. / Seg.</th>
                <th className="px-4 py-2.5 text-right">Movs.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {filteredStock.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-zinc-500">
                    Sin productos en esta vista.
                  </td>
                </tr>
              ) : (
                filteredStock.map((row) => {
                  const min = minMap.get(row.producto.toLowerCase())?.minimo ?? 0;
                  const seg = segMap.get(row.producto.toLowerCase())?.seguridad ?? 0;
                  const threshold = Math.max(min, seg);
                  const low = row.balance <= 0 || (threshold > 0 && row.balance <= threshold);
                  return (
                    <tr key={row.producto} className="hover:bg-stone-50/70">
                      <td className="px-4 py-2.5 font-medium text-zinc-900 flex items-center gap-2">
                        <Package className="h-4 w-4 text-zinc-400 shrink-0" />
                        <span>{row.producto}</span>
                      </td>
                      <td className="px-4 py-2.5 text-xs uppercase font-semibold text-zinc-500">
                        {row.clase || '—'}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono font-bold tabular-nums ${
                          low ? 'text-rose-700' : 'text-zinc-900'
                        }`}
                      >
                        {row.balance.toFixed(2)} {row.ud}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-zinc-500">
                        {threshold > 0 ? `${threshold} ${row.ud}` : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-zinc-500">
                        {row.movs}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Manual adjustment */}
      {!readOnly && (
        <form onSubmit={handleAddManualMov} className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-stone-200">
            <div>
              <h4 className="text-sm font-bold text-zinc-900">Ajuste manual de stock</h4>
              <p className="text-xs text-zinc-500">Regularizaciones de almacén, devoluciones o inventario inicial.</p>
            </div>
            <ArrowDownUp className="h-4 w-4 text-[#7C2D50]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Producto</label>
              <input
                type="text"
                list="stock-live-prods"
                required
                value={movProducto}
                onChange={(e) => setMovProducto(e.target.value)}
                placeholder="Nombre producto o MP"
                className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
              />
              <datalist id="stock-live-prods">
                {knownProducts.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Sentido</label>
              <select
                value={movSentido}
                onChange={(e) => setMovSentido(e.target.value as 'in' | 'out')}
                className="w-full h-10 rounded-lg border border-stone-300 bg-white px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
              >
                <option value="in">Entrada (+)</option>
                <option value="out">Salida (−)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Cantidad</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={movCantidad}
                onChange={(e) => setMovCantidad(e.target.value)}
                className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono tabular-nums focus:border-[#7C2D50] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Ud / Clase</label>
              <div className="flex gap-1">
                <select
                  value={movUd}
                  onChange={(e) => setMovUd(e.target.value)}
                  className="w-1/2 h-10 rounded-lg border border-stone-300 bg-white px-2 text-xs"
                >
                  <option value="kg">kg</option>
                  <option value="ud">ud</option>
                </select>
                <select
                  value={movClase}
                  onChange={(e) => setMovClase(e.target.value as 'mp' | 'pt')}
                  className="w-1/2 h-10 rounded-lg border border-stone-300 bg-white px-2 text-xs"
                >
                  <option value="mp">MP</option>
                  <option value="pt">PT</option>
                </select>
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Lote</label>
              <input
                type="text"
                value={movLote}
                onChange={(e) => setMovLote(e.target.value)}
                placeholder="Opcional"
                className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono uppercase focus:border-[#7C2D50] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={movNota}
              onChange={(e) => setMovNota(e.target.value)}
              placeholder="Motivo del ajuste manual"
              className="flex-1 h-10 rounded-lg border border-stone-300 px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
            />
            <button
              type="submit"
              disabled={saving}
              className="h-10 rounded-lg bg-[#7C2D50] px-5 text-sm font-semibold text-white hover:bg-[#642340]"
            >
              Registrar ajuste
            </button>
          </div>
        </form>
      )}

      {/* Recent movements */}
      <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-200">
          <h4 className="text-sm font-semibold text-zinc-900">Últimos movimientos de almacén</h4>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-stone-50 font-semibold text-zinc-500 border-b border-stone-200">
              <tr>
                <th className="px-4 py-2.5">Fecha</th>
                <th className="px-4 py-2.5">Producto</th>
                <th className="px-4 py-2.5">Motivo</th>
                <th className="px-4 py-2.5">Lote</th>
                <th className="px-4 py-2.5 text-right">Cantidad</th>
                <th className="px-4 py-2.5">Usuario</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {recentMovs.map((m) => {
                const isIn = m.sentido === 'in' || m.sentido === 'entrada';
                return (
                  <tr key={m.id} className="hover:bg-stone-50/70">
                    <td className="px-4 py-2 font-mono tabular-nums text-zinc-500">{m.fecha}</td>
                    <td className="px-4 py-2 font-medium text-zinc-900">{String(m.producto || '—')}</td>
                    <td className="px-4 py-2 text-zinc-600">{String(m.motivo || '—')}</td>
                    <td className="px-4 py-2 font-mono text-zinc-600">{String(m.lote || '—')}</td>
                    <td
                      className={`px-4 py-2 text-right font-mono font-bold tabular-nums ${
                        isIn ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {isIn ? '+' : '−'}
                      {Number(m.cantidad).toFixed(2)} {String(m.ud || 'ud')}
                    </td>
                    <td className="px-4 py-2 text-zinc-600">{m.registradoPor}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
