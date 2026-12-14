import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Printer, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { useAppcc } from '../../context/AppccContext';
import {
  collectLotEntries,
  evaluatePesada,
  makeLote,
  planFromRecipe,
  RolePolicy,
  scaleRecipe,
  searchLotTrace,
  todayStr,
  unitsFromKg,
  validateFifoPlan,
} from '../../services/domain';
import { FifoPlanLine } from '../../types/appcc';
import { SignOffBlock } from '../ui/SignOffBlock';
import { LotLabelData, LotLabelModal } from '../ui/LotLabelModal';

export const TrazabilidadModule: React.FC<{ initialTab: 'trazabilidad' | 'pesadas' | 'recetario' }> = ({
  initialTab,
}) => {
  const { db, session, addRecord, notify, setActiveMod, prefillTrazabilidad, setPrefillTrazabilidad } = useAppcc();
  const activeRecetas = useMemo(() => db.recetas.filter((r) => r.activo), [db.recetas]);

  const [selectedProd, setSelectedProd] = useState<string>(
    prefillTrazabilidad?.producto || activeRecetas[0]?.producto || '',
  );
  const [kgMasa, setKgMasa] = useState<string>(
    prefillTrazabilidad?.kgMasa ? String(prefillTrazabilidad.kgMasa) : '25',
  );
  const [lotePt, setLotePt] = useState<string>(() => makeLote(selectedProd || 'LOTE'));
  const [realWeights, setRealWeights] = useState<Record<number, string>>({});
  const [notas, setNotas] = useState<string>('');
  const [signOperario, setSignOperario] = useState<string>(session?.operario || '');
  const [signPin, setSignPin] = useState<string>('');
  const [saving, setSaving] = useState(false);

  // Bidirectional lot search
  const [lotQuery, setLotQuery] = useState('');
  const [lotSearchResult, setLotSearchResult] = useState<ReturnType<typeof searchLotTrace> | null>(null);
  const [labelData, setLabelData] = useState<LotLabelData | null>(null);
  const [lastSavedLabel, setLastSavedLabel] = useState<LotLabelData | null>(null);

  useEffect(() => {
    if (prefillTrazabilidad) {
      setSelectedProd(prefillTrazabilidad.producto);
      setKgMasa(String(prefillTrazabilidad.kgMasa));
      setLotePt(makeLote(prefillTrazabilidad.producto));
      setPrefillTrazabilidad(null);
    }
  }, [prefillTrazabilidad, setPrefillTrazabilidad]);

  const receta = useMemo(
    () => activeRecetas.find((r) => r.producto === selectedProd) || null,
    [activeRecetas, selectedProd],
  );

  const numericMasa = Number(kgMasa.replace(',', '.')) || 0;
  const lotEntries = useMemo(() => collectLotEntries(db.records), [db.records]);

  const fifoPlan = useMemo(() => {
    if (!receta || numericMasa <= 0) return null;
    return planFromRecipe(receta, numericMasa, lotEntries);
  }, [lotEntries, numericMasa, receta]);

  const fifoValidation = useMemo(() => {
    if (!fifoPlan) return null;
    return validateFifoPlan(fifoPlan);
  }, [fifoPlan]);

  // Reset realWeights when recipe or target masa changes
  useEffect(() => {
    if (!fifoPlan) {
      setRealWeights({});
      return;
    }
    const next: Record<number, string> = {};
    fifoPlan.lineas.forEach((ln, idx) => {
      next[idx] = String(ln.kgNecesario);
    });
    setRealWeights(next);
  }, [selectedProd, numericMasa]); // eslint-disable-line react-hooks/exhaustive-deps

  const computedLines: FifoPlanLine[] = useMemo(() => {
    if (!fifoPlan) return [];
    return fifoPlan.lineas.map((ln, idx) => {
      const raw = realWeights[idx];
      const realVal = raw != null && raw !== '' ? Number(raw.replace(',', '.')) : null;
      const ev = realVal != null && !Number.isNaN(realVal)
        ? evaluatePesada(ln.kgNecesario, realVal, db.limits.pesadaPct)
        : { ok: true, pct: null };
      return {
        ...ln,
        kgReal: realVal != null && !Number.isNaN(realVal) ? realVal : null,
        desvioPct: ev.pct,
      };
    });
  }, [db.limits.pesadaPct, fifoPlan, realWeights]);

  const sumTeo = computedLines.reduce((acc, l) => acc + l.kgNecesario, 0);
  const sumReal = computedLines.reduce((acc, l) => acc + (l.kgReal ?? 0), 0);
  const totalDesvio = evaluatePesada(sumTeo, sumReal, db.limits.pesadaPct);
  const outOfTolCount = computedLines.filter(
    (l) => l.desvioPct != null && Math.abs(l.desvioPct) > db.limits.pesadaPct,
  ).length;

  const isReadOnly = RolePolicy.isReadOnlyForModule(initialTab, session);

  // Recetario view
  if (initialTab === 'recetario') {
    const scaled = receta && numericMasa > 0 ? scaleRecipe(receta, numericMasa) : [];
    const estimatedUnits = receta && numericMasa > 0 ? unitsFromKg(receta, numericMasa) : null;

    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
          <div className="pb-4 border-b border-stone-200">
            <h3 className="text-base font-bold text-zinc-900">Escandallo y cálculo de pesadas</h3>
            <p className="text-xs text-zinc-500">
              Escala cualquier receta activa sin gluten a los kg de masa deseados y pásalo directo a fabricación.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Producto con receta</label>
              <select
                value={selectedProd}
                onChange={(e) => setSelectedProd(e.target.value)}
                className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
              >
                {activeRecetas.map((r) => (
                  <option key={r.id} value={r.producto}>
                    {r.producto} ({r.siglas})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">Kg de masa objetivo</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={kgMasa}
                onChange={(e) => setKgMasa(e.target.value)}
                className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm font-mono font-semibold tabular-nums focus:border-[#7C2D50] focus:outline-none"
              />
            </div>
          </div>

          {receta && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-stone-50 border border-stone-200 px-4 py-3 text-xs text-zinc-700">
              <div className="space-y-1">
                <div>
                  <span className="font-semibold text-zinc-900">{receta.producto}</span> · Fórmula base:{' '}
                  <span className="font-mono tabular-nums">
                    {scaled[0]?.baseKg.toFixed(2) || '0'} kg
                  </span>{' '}
                  · Unidades estimadas:{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {estimatedUnits != null ? `${estimatedUnits} ud (${receta.pesoUnitarioG} g/ud)` : '—'}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-600">
                  <span className="font-semibold text-emerald-800">Sin gluten (&lt; 20 ppm)</span> · Alérgenos:{' '}
                  {receta.alergenos && receta.alergenos.length > 0 ? receta.alergenos.join(', ') : 'Sin alérgenos declarados adicionales'}
                </div>
              </div>
              {session?.mods.includes('trazabilidad') && (
                <button
                  type="button"
                  onClick={() => {
                    setPrefillTrazabilidad({ producto: receta.producto, kgMasa: numericMasa || 20 });
                    setActiveMod('trazabilidad');
                  }}
                  className="h-9 rounded-lg bg-[#7C2D50] px-3.5 text-xs font-semibold text-white hover:bg-[#642340] flex items-center gap-1.5"
                >
                  <span>Pasar a Trazabilidad</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          <div className="overflow-x-auto border border-stone-200 rounded-xl">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-50 text-xs font-semibold text-zinc-500 border-b border-stone-200">
                <tr>
                  <th className="px-4 py-2.5">Ingrediente / Materia prima</th>
                  <th className="px-4 py-2.5 text-right">Fórmula base (kg)</th>
                  <th className="px-4 py-2.5 text-right">Cantidad escalada (kg)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {scaled.map((line) => (
                  <tr key={line.nombre} className="hover:bg-stone-50/70">
                    <td className="px-4 py-2.5 font-medium text-zinc-900">{line.nombre}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-500">
                      {line.cantidadTeorica.toFixed(3)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-zinc-900">
                      {line.cantidadEscalada.toFixed(3)} kg
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  async function handleSaveFabricacion(e: React.FormEvent) {
    e.preventDefault();
    if (!receta || !computedLines.length) {
      notify('Selecciona un producto con receta y kg de masa.', 'error');
      return;
    }
    if (computedLines.some((l) => l.kgReal == null || l.kgReal < 0)) {
      notify('Introduce los kg pesados reales de cada ingrediente.', 'error');
      return;
    }
    if (outOfTolCount > 0 && !notas.trim()) {
      notify(`Hay ${outOfTolCount} línea(s) con desvío > ±${db.limits.pesadaPct}%. Documenta el motivo en notas.`, 'error');
      return;
    }

    setSaving(true);
    try {
      const lotesResumen = computedLines
        .map((l) => (l.esAgua ? `${l.nombre}: (agua red)` : `${l.nombre}: ${l.lote || 'SIN-LOTE'} (${l.kgReal} kg)`))
        .join(' | ');

      const savedLote = lotePt.trim() || makeLote(receta.siglas);
      const payload = {
        fecha: todayStr(),
        producto: receta.producto,
        lote: savedLote,
        kg_masa: numericMasa,
        kg_teo: Number(sumTeo.toFixed(3)),
        kg: Number(sumReal.toFixed(3)),
        desvioPct: totalDesvio.pct,
        lotes_mp: lotesResumen,
        ingredientes: computedLines,
        alergenos: receta.alergenos || [],
        notas: notas.trim(),
      };

      await addRecord(initialTab === 'pesadas' ? 'pesadas' : 'trazabilidad', payload, {
        signOffOperario: signOperario,
        signOffPin: signPin,
      });

      if (initialTab === 'pesadas') {
        await addRecord(
          'trazabilidad',
          { ...payload, desdePesada: true },
          { signOffOperario: signOperario, signOffPin: signPin },
        );
      }

      setLastSavedLabel({
        titulo: 'Etiqueta de lote fabricado',
        producto: receta.producto,
        lote: savedLote,
        fechaElaboracion: payload.fecha,
        cantidad: `${payload.kg} kg masa`,
        instalacion: session?.instalacionName,
        operario: signOperario || session?.operario,
        alergenos: receta.alergenos || [],
        notas: payload.notas || undefined,
        tipo: 'pt',
      });

      notify(
        initialTab === 'pesadas'
          ? `Pesada y trazabilidad guardadas (${savedLote})`
          : `Fabricación registrada con lote ${savedLote}`,
      );
      setLotePt(makeLote(receta.siglas));
      setNotas('');
      setSignPin('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al guardar fabricación', 'error');
    } finally {
      setSaving(false);
    }
  }

  const fabHistory = useMemo(
    () =>
      db.records
        .filter((r) => r.type === (initialTab === 'pesadas' ? 'pesadas' : 'trazabilidad'))
        .slice(0, 40),
    [db.records, initialTab],
  );

  return (
    <div className="space-y-6">
      {!isReadOnly && (
        <form onSubmit={handleSaveFabricacion} className="rounded-xl border border-stone-200 bg-white p-5 space-y-5">
          <div className="pb-4 border-b border-stone-200">
            <h3 className="text-base font-bold text-zinc-900">
              {initialTab === 'pesadas' ? 'Control de pesadas (teórico vs real)' : 'Trazabilidad de fabricación FIFO/FEFO'}
            </h3>
            <p className="text-xs text-zinc-500">
              Asigna automáticamente los lotes más próximos a caducar (FEFO) y valida desvíos de pesada (±{db.limits.pesadaPct}%).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">Producto (receta)</label>
              <select
                value={selectedProd}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedProd(val);
                  const r = activeRecetas.find((x) => x.producto === val);
                  setLotePt(makeLote(r?.siglas || val));
                }}
                className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
              >
                {activeRecetas.map((r) => (
                  <option key={r.id} value={r.producto}>
                    {r.producto}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">Kg de masa total</label>
              <input
                type="number"
                step="0.001"
                min="0.1"
                required
                value={kgMasa}
                onChange={(e) => setKgMasa(e.target.value)}
                className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm font-mono font-bold tabular-nums focus:border-[#7C2D50] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">Lote PT generado</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={lotePt}
                  onChange={(e) => setLotePt(e.target.value)}
                  className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm font-mono font-semibold focus:border-[#7C2D50] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setLotePt(makeLote(receta?.siglas || selectedProd))}
                  className="h-11 px-3 rounded-lg border border-stone-300 bg-stone-50 text-zinc-700 hover:bg-stone-100 shrink-0"
                  title="Regenerar lote"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {receta && (
            <div className="rounded-lg border border-stone-200 bg-stone-50/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-zinc-700">
                <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
                <span>
                  <span className="font-semibold text-emerald-800">Sin gluten</span> · Alérgenos de receta:{' '}
                  <span className="font-medium text-zinc-900">
                    {receta.alergenos && receta.alergenos.length > 0 ? receta.alergenos.join(', ') : 'Ninguno adicional'}
                  </span>
                </span>
              </div>
              {lastSavedLabel && (
                <button
                  type="button"
                  onClick={() => setLabelData(lastSavedLabel)}
                  className="touch-compact inline-flex items-center gap-1.5 rounded-lg border border-[#7C2D50]/30 bg-white px-2.5 py-1 text-xs font-semibold text-[#7C2D50] hover:bg-[#FDF2F6]"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Imprimir etiqueta ({lastSavedLabel.lote})</span>
                </button>
              )}
            </div>
          )}

          {fifoValidation && (fifoValidation.errors.length > 0 || fifoValidation.warnings.length > 0) && (
            <div className="space-y-1.5">
              {fifoValidation.errors.map((err) => (
                <div
                  key={err}
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 flex items-center gap-2"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{err}</span>
                </div>
              ))}
              {fifoValidation.warnings.map((w) => (
                <div
                  key={w}
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800"
                >
                  {w}
                </div>
              ))}
            </div>
          )}

          {/* Ingredient weighing table */}
          <div className="overflow-x-auto border border-stone-200 rounded-xl">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-50 text-xs font-semibold text-zinc-500 border-b border-stone-200">
                <tr>
                  <th className="px-4 py-2.5">Materia prima</th>
                  <th className="px-4 py-2.5">Lote FIFO / Caducidad</th>
                  <th className="px-4 py-2.5 text-right">Kg teórico</th>
                  <th className="px-4 py-2.5 text-right">Kg pesados ahora</th>
                  <th className="px-4 py-2.5 text-right">Desvío</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {computedLines.map((ln, idx) => {
                  const over = ln.desvioPct != null && Math.abs(ln.desvioPct) > db.limits.pesadaPct;
                  return (
                    <tr key={`${ln.nombre}-${idx}`} className="hover:bg-stone-50/70">
                      <td className="px-4 py-2.5 font-medium text-zinc-900">{ln.nombre}</td>
                      <td className="px-4 py-2.5 text-xs">
                        {ln.esAgua ? (
                          <span className="text-zinc-500">Agua de red (sin lote)</span>
                        ) : ln.missingLot ? (
                          <span className="font-semibold text-rose-700">Sin lote en recepción</span>
                        ) : (
                          <span className="font-mono text-zinc-700">
                            {ln.lote}
                            {ln.caducidad ? ` · cad. ${ln.caducidad}` : ''}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-600">
                        {ln.kgNecesario.toFixed(3)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <input
                          type="number"
                          step="0.001"
                          min="0"
                          required
                          value={realWeights[idx] ?? ''}
                          onChange={(e) =>
                            setRealWeights((prev) => ({ ...prev, [idx]: e.target.value }))
                          }
                          className="w-28 h-9 rounded-lg border border-stone-300 bg-white px-2 text-right font-mono font-semibold tabular-nums focus:border-[#7C2D50] focus:outline-none"
                        />
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums ${
                          over ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {ln.desvioPct != null ? `${ln.desvioPct > 0 ? '+' : ''}${ln.desvioPct.toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-stone-50 border-t border-stone-200 text-xs font-semibold">
                <tr>
                  <td colSpan={2} className="px-4 py-2.5 text-zinc-700">
                    Totales de amasado
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-700">
                    {sumTeo.toFixed(3)} kg
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-900">
                    {sumReal.toFixed(3)} kg
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right font-mono tabular-nums ${
                      totalDesvio.ok ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {totalDesvio.pct != null ? `${totalDesvio.pct > 0 ? '+' : ''}${totalDesvio.pct}%` : '—'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Observaciones {outOfTolCount > 0 && <span className="text-rose-600">*</span>}
            </label>
            <input
              type="text"
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              placeholder="Anotaciones del amasado o justificación si hay desvío"
              className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
            />
          </div>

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
              {saving ? 'Guardando…' : 'Guardar fabricación y lotes'}
            </button>
          </div>
        </form>
      )}

      {/* Bidirectional Lot Tracer */}
      <div className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-zinc-900">Buscador bidireccional de lotes</h4>
            <p className="text-xs text-zinc-500">
              Traza hacia atrás (recepción MP), fabricación interna y hacia adelante (salidas / mermas).
            </p>
          </div>
          <div className="flex gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={lotQuery}
                onChange={(e) => setLotQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    setLotSearchResult(searchLotTrace(db.records, lotQuery));
                  }
                }}
                placeholder="Ej. HA-2612-01 o HASG-2612-01"
                className="w-full h-9 rounded-lg border border-stone-300 pl-9 pr-3 text-xs font-mono focus:border-[#7C2D50] focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setLotSearchResult(searchLotTrace(db.records, lotQuery))}
              className="h-9 rounded-lg bg-zinc-900 px-3.5 text-xs font-semibold text-white hover:bg-zinc-800"
            >
              Rastrear
            </button>
          </div>
        </div>

        {lotSearchResult && (
          <div className="space-y-3 pt-2 border-t border-stone-200">
            <div className="text-xs font-semibold text-[#7C2D50]">{lotSearchResult.resumen}</div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
                <div className="text-xs font-semibold text-zinc-700 mb-2">1. Hacia atrás (Recepciones MP)</div>
                {lotSearchResult.haciaAtras.length === 0 ? (
                  <p className="text-xs text-zinc-500">Sin recepciones coincidentes</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {lotSearchResult.haciaAtras.map((r) => (
                      <li key={r.id} className="text-zinc-800">
                        <span className="font-semibold">{String(r.producto || r.materia)}</span> ·{' '}
                        <span className="font-mono">{String(r.lote)}</span> · {r.fecha}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
                <div className="text-xs font-semibold text-zinc-700 mb-2">2. Fabricación / Pesadas</div>
                {lotSearchResult.fabricaciones.length === 0 ? (
                  <p className="text-xs text-zinc-500">Sin fabricaciones coincidentes</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {lotSearchResult.fabricaciones.map((r) => (
                      <li key={r.id} className="text-zinc-800">
                        <span className="font-semibold">{String(r.producto)}</span> · Lote{' '}
                        <span className="font-mono">{String(r.lote || '—')}</span> · {r.fecha}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
                <div className="text-xs font-semibold text-zinc-700 mb-2">3. Hacia adelante (Salidas)</div>
                {lotSearchResult.haciaAdelante.length === 0 ? (
                  <p className="text-xs text-zinc-500">Sin envíos coincidentes</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {lotSearchResult.haciaAdelante.map((r) => (
                      <li key={r.id} className="text-zinc-800">
                        <span className="font-semibold">{String(r.destino || r.producto)}</span> ·{' '}
                        <span className="font-mono">{String(r.cantidad)} {String(r.ud || '')}</span> · {r.fecha}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* History */}
      <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
          <h4 className="text-sm font-semibold text-zinc-900">Historial de fabricaciones y pesadas</h4>
          <span className="text-xs text-zinc-500 font-mono tabular-nums">{fabHistory.length} registros</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-stone-50 text-xs font-semibold text-zinc-500 border-b border-stone-200">
              <tr>
                <th className="px-4 py-2.5">Fecha</th>
                <th className="px-4 py-2.5">Producto</th>
                <th className="px-4 py-2.5">Lote PT</th>
                <th className="px-4 py-2.5 text-right">Kg reales</th>
                <th className="px-4 py-2.5">Lotes MP usados</th>
                <th className="px-4 py-2.5">Operario</th>
                <th className="px-4 py-2.5 text-right">Etiqueta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {fabHistory.map((r) => {
                const matchedRec = db.recetas.find(
                  (rec) => rec.producto.toLowerCase() === String(r.producto || '').toLowerCase(),
                );
                const recAlergs = Array.isArray(r.alergenos)
                  ? (r.alergenos as string[])
                  : matchedRec?.alergenos || [];
                return (
                  <tr key={r.id} className="hover:bg-stone-50/70">
                    <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-zinc-600">{r.fecha}</td>
                    <td className="px-4 py-2.5 font-medium text-zinc-900">
                      <div>{String(r.producto || '—')}</div>
                      {recAlergs.length > 0 && (
                        <div className="text-[11px] text-zinc-500">Alérg.: {recAlergs.join(', ')}</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-[#7C2D50] font-semibold">
                      {String(r.lote || '—')}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-900">
                      {r.kg != null ? `${String(r.kg)} kg` : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-zinc-600 max-w-md truncate">
                      {String(r.lotes_mp || '—')}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-zinc-600">
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        {r.firmadoPor || r.registradoPor}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setLabelData({
                            titulo: 'Etiqueta de lote fabricado',
                            producto: String(r.producto || 'Producto sin gluten'),
                            lote: String(r.lote || '—'),
                            fechaElaboracion: r.fecha,
                            cantidad: r.kg != null ? `${String(r.kg)} kg masa` : undefined,
                            instalacion: r.instalacionName,
                            operario: r.firmadoPor || r.registradoPor,
                            alergenos: recAlergs,
                            notas: r.notas ? String(r.notas) : undefined,
                            tipo: 'pt',
                          })
                        }
                        className="touch-compact inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-zinc-700 hover:bg-stone-50"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>Etiqueta</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <LotLabelModal label={labelData} onClose={() => setLabelData(null)} />
    </div>
  );
};
