import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Minus, Plus, Search, ShieldCheck, Thermometer, XCircle } from 'lucide-react';
import { useAppcc } from '../../context/AppccContext';
import { evaluateTemp, nowTimeStr, RolePolicy, todayStr } from '../../services/domain';
import { AppccRecord } from '../../types/appcc';
import { SignOffBlock } from '../ui/SignOffBlock';
import { VerifyQualityModal } from '../ui/VerifyQualityModal';

export const TemperaturasModule: React.FC<{ isTienda?: boolean }> = ({ isTienda = false }) => {
  const { db, session, addRecord, notify, touchMode } = useAppcc();
  const recordType = isTienda ? 'temp_tienda' : 'temperaturas';
  const readOnly = RolePolicy.isReadOnlyForModule(isTienda ? 'temp_tienda' : 'temperaturas', session);
  const canVerify = RolePolicy.canVerifyAppcc(session);

  const activeInsts = db.instalaciones.filter((i) => i.active);
  const [instId, setInstId] = useState<string>(session?.instalacionId || activeInsts[0]?.id || 'inst_ventilla');

  useEffect(() => {
    if (session?.instalacionId && activeInsts.some((i) => i.id === session.instalacionId)) {
      setInstId(session.instalacionId);
    }
  }, [session?.instalacionId]);

  const equipos = useMemo(
    () =>
      db.equipos.filter(
        (e) => e.active && e.instalacionId === instId && e.tipo.toLowerCase() !== 'medida',
      ),
    [db.equipos, instId],
  );

  const [punto, setPunto] = useState<string>(equipos[0]?.name || '');
  const [valor, setValor] = useState<string>('');
  const [fecha, setFecha] = useState<string>(todayStr());
  const [hora, setHora] = useState<string>(nowTimeStr());
  const [obs, setObs] = useState<string>('');
  const [signOperario, setSignOperario] = useState<string>(session?.operario || '');
  const [signPin, setSignPin] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [verifyTarget, setVerifyTarget] = useState<AppccRecord | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (equipos.length && !equipos.some((e) => e.name === punto)) {
      setPunto(equipos[0].name);
    } else if (!equipos.length) {
      setPunto('');
    }
  }, [equipos, punto]);

  const selectedEquipo = useMemo(
    () => equipos.find((e) => e.name === punto) || null,
    [equipos, punto],
  );

  const numericVal = valor.trim() !== '' ? Number(valor.replace(',', '.')) : NaN;
  const evalResult = useMemo(() => {
    if (Number.isNaN(numericVal) || !punto) return null;
    return evaluateTemp(punto, numericVal, db.limits, selectedEquipo);
  }, [db.limits, numericVal, punto, selectedEquipo]);

  const conforme = evalResult ? (evalResult.ok ? 'Sí' : 'No') : 'Sí';

  const quickPresets = useMemo(() => {
    if (
      selectedEquipo &&
      typeof selectedEquipo.tempMin === 'number' &&
      typeof selectedEquipo.tempMax === 'number' &&
      selectedEquipo.tempMax > selectedEquipo.tempMin
    ) {
      const min = selectedEquipo.tempMin;
      const max = selectedEquipo.tempMax;
      const span = max - min;
      const pts = [
        Math.round((min + span * 0.25) * 10) / 10,
        Math.round((min + span * 0.5) * 10) / 10,
        Math.round((min + span * 0.75) * 10) / 10,
        Math.round((max + Math.min(2, Math.max(0.5, span * 0.15))) * 10) / 10,
      ];
      return Array.from(new Set(pts));
    }
    const p = `${punto} ${selectedEquipo?.tipo || ''}`.toLowerCase();
    if (p.includes('negativ') || p.includes('ultra')) return [-21.0, -19.5, -18.5, -17.0];
    if (p.includes('abatidor')) return [-18.0, -5.0, 2.0, 4.0];
    if (p.includes('obrador')) return [16.0, 18.5, 20.0, 22.0];
    return [2.0, 3.2, 4.0, 5.5];
  }, [punto, selectedEquipo]);

  function stepTemp(delta: number) {
    const base = Number.isNaN(numericVal) ? quickPresets[1] ?? 3.5 : numericVal;
    const next = Math.round((base + delta) * 10) / 10;
    setValor(next.toFixed(1));
  }

  const history = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.records
      .filter((r) => r.type === recordType || (!isTienda && r.type === 'temperaturas'))
      .filter((r) => {
        if (!q) return true;
        return `${r.punto || ''} ${r.instalacionName || ''} ${r.fecha} ${r.registradoPor}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 80);
  }, [db.records, isTienda, recordType, search]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) {
      notify('Modo solo lectura / verificación para este perfil.', 'warn');
      return;
    }
    if (!punto) {
      notify('Selecciona un equipo de frío de esta sede.', 'error');
      return;
    }
    if (Number.isNaN(numericVal) || numericVal < -45 || numericVal > 95) {
      notify('Introduce una temperatura válida (−45 a 95 °C).', 'error');
      return;
    }
    if (conforme === 'No' && !obs.trim()) {
      notify('Fuera de límites: indica la acción correctora aplicada.', 'error');
      return;
    }

    setSaving(true);
    try {
      const instObj = activeInsts.find((i) => i.id === instId);
      await addRecord(
        recordType,
        {
          fecha,
          hora,
          instalacionId: instId,
          instalacionName: instObj?.name || session?.instalacionName,
          punto,
          valor: numericVal,
          conforme,
          limiteMsg: evalResult?.message || '',
          obs: obs.trim(),
        },
        {
          signOffOperario: signOperario,
          signOffPin: signPin,
        },
      );
      notify(`Temperatura guardada: ${punto} (${numericVal} °C)`);
      setValor('');
      setObs('');
      setSignPin('');
      setHora(nowTimeStr());
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al guardar temperatura', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {!readOnly ? (
        <form onSubmit={handleSubmit} className="rounded-xl border border-stone-200 bg-white p-4 sm:p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-stone-200">
            <div>
              <h3 className="text-base font-bold text-zinc-900">
                {isTienda ? 'Control de frío en tienda' : 'Registro de temperaturas'}
              </h3>
              <p className="text-xs text-zinc-500">
                Selecciona sede, equipo de frío y lectura del termómetro. Si supera el umbral se genera NC automática.
              </p>
            </div>
            <div className="w-full sm:w-64">
              <select
                value={instId}
                onChange={(e) => setInstId(e.target.value)}
                className="w-full h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm font-medium text-zinc-900 focus:border-[#7C2D50] focus:outline-none"
              >
                {activeInsts.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Equipment tactile grid */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Equipo de frío ({equipos.length})
              </label>
            </div>
            {equipos.length === 0 ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                No hay equipos configurados para esta sede. Calidad puede añadirlos en Modificaciones.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                {equipos.map((eq) => {
                  const active = eq.name === punto;
                  const hasLimits = typeof eq.tempMin === 'number' && typeof eq.tempMax === 'number';
                  return (
                    <button
                      key={eq.id}
                      type="button"
                      onClick={() => setPunto(eq.name)}
                      className={`touch-press min-h-[56px] rounded-xl border px-3 py-2 text-left transition-colors ${
                        active
                          ? 'border-[#7C2D50] bg-[#7C2D50] text-white'
                          : 'border-stone-200 bg-stone-50 text-zinc-800 hover:bg-stone-100'
                      }`}
                    >
                      <div className="text-sm font-semibold leading-snug">{eq.name}</div>
                      <div className={`text-[11px] flex items-center justify-between gap-1 ${active ? 'text-white/85' : 'text-zinc-500'}`}>
                        <span className="truncate">{eq.tipo}</span>
                        {hasLimits && (
                          <span className="font-mono tabular-nums shrink-0">
                            {eq.tempMin}…{eq.tempMax}°
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {selectedEquipo && (
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-stone-50 border border-stone-200 px-3 py-2 text-xs text-zinc-600">
                <span>
                  <strong className="text-zinc-800">Rango crítico:</strong>{' '}
                  <span className="font-mono tabular-nums">
                    {typeof selectedEquipo.tempMin === 'number' && typeof selectedEquipo.tempMax === 'number'
                      ? `${selectedEquipo.tempMin} °C a ${selectedEquipo.tempMax} °C`
                      : 'Regla general por tipo'}
                  </span>
                </span>
                {selectedEquipo.patronCalibracion && (
                  <span>
                    <strong className="text-zinc-800">Patrón:</strong> {selectedEquipo.patronCalibracion}
                  </span>
                )}
                {selectedEquipo.notas && (
                  <span className="text-zinc-500">{selectedEquipo.notas}</span>
                )}
              </div>
            )}
          </div>

          {/* Numeric reading, touch steppers & date/time */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-6 space-y-2.5">
              <label className="block text-xs font-medium text-zinc-700">
                Temperatura (°C) <span className="text-rose-600">*</span>
              </label>
              <div className="flex items-stretch gap-2">
                <button
                  type="button"
                  onClick={() => stepTemp(-0.5)}
                  className="touch-press min-w-[52px] h-13 rounded-xl border border-stone-300 bg-stone-50 flex flex-col items-center justify-center text-zinc-800 hover:bg-stone-100"
                  aria-label="Restar 0.5 grados"
                >
                  <Minus className="h-3.5 w-3.5" />
                  <span className="text-[11px] font-mono font-bold">0.5</span>
                </button>
                <div className="relative flex-1">
                  <Thermometer className="h-4 w-4 text-zinc-400 absolute left-3 top-4" />
                  <input
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    required
                    value={valor}
                    onChange={(e) => setValor(e.target.value)}
                    placeholder="Ej. 3.5 o -18.5"
                    className="w-full h-13 rounded-xl border border-stone-300 bg-white pl-9 pr-11 text-xl font-mono font-bold tabular-nums text-zinc-900 focus:border-[#7C2D50] focus:outline-none"
                  />
                  <span className="absolute right-3 top-4 text-sm font-mono text-zinc-400">°C</span>
                </div>
                <button
                  type="button"
                  onClick={() => stepTemp(0.5)}
                  className="touch-press min-w-[52px] h-13 rounded-xl border border-stone-300 bg-stone-50 flex flex-col items-center justify-center text-zinc-800 hover:bg-stone-100"
                  aria-label="Sumar 0.5 grados"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span className="text-[11px] font-mono font-bold">0.5</span>
                </button>
              </div>

              {/* Quick tactile temperature presets & fine ±0.1 */}
              <div className="flex flex-wrap items-center gap-1.5">
                {quickPresets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setValor(preset.toFixed(1))}
                    className="touch-press h-9 rounded-lg border border-stone-200 bg-stone-50 px-3 text-xs font-mono font-semibold text-zinc-800 hover:border-[#7C2D50] hover:bg-[#FDF2F6]"
                  >
                    {preset.toFixed(1)} °C
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => stepTemp(-0.1)}
                  className="touch-press h-9 rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-mono text-zinc-600 hover:bg-stone-50"
                >
                  −0.1
                </button>
                <button
                  type="button"
                  onClick={() => stepTemp(0.1)}
                  className="touch-press h-9 rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-mono text-zinc-600 hover:bg-stone-50"
                >
                  +0.1
                </button>
              </div>

              {evalResult && (
                <div
                  className={`flex items-center gap-1.5 text-xs font-medium ${
                    evalResult.ok ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {evalResult.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                  <span>{evalResult.message}</span>
                </div>
              )}
            </div>

            <div className="lg:col-span-6 grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Fecha</label>
                <input
                  type="date"
                  required
                  value={fecha}
                  onChange={(e) => setFecha(e.target.value)}
                  className="w-full h-13 rounded-xl border border-stone-300 bg-white px-3 text-sm font-mono tabular-nums focus:border-[#7C2D50] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Hora</label>
                <input
                  type="time"
                  required
                  value={hora}
                  onChange={(e) => setHora(e.target.value)}
                  className="w-full h-13 rounded-xl border border-stone-300 bg-white px-3 text-sm font-mono tabular-nums focus:border-[#7C2D50] focus:outline-none"
                />
              </div>

              <div className="col-span-2 sm:col-span-1">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Estado</label>
                <div
                  className={`h-13 rounded-xl border px-3 flex items-center justify-center text-sm font-semibold ${
                    conforme === 'No'
                      ? 'border-rose-200 bg-rose-50 text-rose-700'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {conforme === 'No' ? 'Fuera límite' : 'Conforme'}
                </div>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Observaciones / acción correctora {conforme === 'No' && <span className="text-rose-600">*</span>}
            </label>
            <textarea
              rows={2}
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              placeholder={
                conforme === 'No'
                  ? 'Obligatorio: describe qué se ha hecho ante el desvío térmico'
                  : 'Opcional: incidencias de puerta, escarcha o mantenimiento'
              }
              className="w-full rounded-xl border border-stone-300 bg-white p-3 text-sm focus:border-[#7C2D50] focus:outline-none"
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
              disabled={saving || !punto}
              className={`touch-press w-full sm:w-auto rounded-xl bg-[#7C2D50] px-6 font-semibold text-white hover:bg-[#642340] disabled:opacity-50 ${
                touchMode ? 'h-13 text-base' : 'h-11 text-sm'
              }`}
            >
              {saving ? 'Guardando…' : 'Guardar lectura de temperatura'}
            </button>
          </div>
        </form>
      ) : (
        <div className="rounded-xl border border-stone-200 bg-white p-4 text-sm text-zinc-600 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#7C2D50]" />
          <span>
            Vista de supervisión y 2ª firma de Calidad. Los valores térmicos originales son inmutables.
          </span>
        </div>
      )}

      {/* History */}
      <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h4 className="text-sm font-semibold text-zinc-900">Historial de lecturas térmicas</h4>
          <div className="relative w-full sm:w-64">
            <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-3" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar equipo, sede, fecha…"
              className="w-full h-10 rounded-xl border border-stone-200 pl-9 pr-3 text-xs focus:border-[#7C2D50] focus:outline-none"
            />
          </div>
        </div>

        {/* Mobile / Compact Touch Card View */}
        <div className="md:hidden divide-y divide-stone-200">
          {history.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-zinc-500">
              Sin registros de temperatura todavía.
            </div>
          ) : (
            history.map((r) => (
              <div key={r.id} className="p-4 flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-mono tabular-nums text-zinc-500">
                    {r.fecha} {r.hora || ''} · {r.instalacionName || '—'}
                  </div>
                  <div className="text-sm font-bold text-zinc-900 truncate">{String(r.punto || '—')}</div>
                  <div className="text-xs text-zinc-600">
                    Op: {r.firmadoPor || r.registradoPor}
                    {(r.verified || r.firmaCalidadOk) && (
                      <span className="text-emerald-700 font-medium">
                        {' '}
                        · Cal: {r.firmaCalidadPor || r.verifiedBy}
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0 space-y-1.5">
                  <div className="text-base font-mono font-bold tabular-nums text-zinc-900">
                    {String(r.valor)} °C
                  </div>
                  <div
                    className={`text-xs font-semibold ${
                      r.conforme === 'No' ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {r.conforme === 'No' ? 'Fuera límite' : 'Conforme'}
                  </div>
                  {canVerify && !(r.verified || r.firmaCalidadOk) && (
                    <button
                      type="button"
                      onClick={() => setVerifyTarget(r)}
                      className="touch-press rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#7C2D50]"
                    >
                      Firmar
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop / Landscape Tablet Table View */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-stone-50 text-xs font-semibold text-zinc-500 border-b border-stone-200">
              <tr>
                <th className="px-4 py-2.5">Fecha y hora</th>
                <th className="px-4 py-2.5">Instalación</th>
                <th className="px-4 py-2.5">Equipo / punto</th>
                <th className="px-4 py-2.5 text-right">Lectura</th>
                <th className="px-4 py-2.5">Estado</th>
                <th className="px-4 py-2.5">1ª / 2ª Firma</th>
                {canVerify && <th className="px-4 py-2.5 text-right">Verif.</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-zinc-500">
                    Sin registros de temperatura todavía.
                  </td>
                </tr>
              ) : (
                history.map((r) => (
                  <tr key={r.id} className="hover:bg-stone-50/70">
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-zinc-600">
                      {r.fecha} {r.hora || ''}
                    </td>
                    <td className="px-4 py-3 text-zinc-700">{r.instalacionName || '—'}</td>
                    <td className="px-4 py-3 font-medium text-zinc-900">{String(r.punto || '—')}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-zinc-900">
                      {String(r.valor)} °C
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs font-semibold ${
                          r.conforme === 'No' ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {r.conforme === 'No' ? 'Fuera límite' : 'Conforme'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-600">
                      <div>Op: {r.firmadoPor || r.registradoPor}</div>
                      {r.verified || r.firmaCalidadOk ? (
                        <div className="text-emerald-700 font-medium">
                          Cal: {r.firmaCalidadPor || r.verifiedBy}
                        </div>
                      ) : (
                        <div className="text-amber-700">Pendiente 2ª firma</div>
                      )}
                    </td>
                    {canVerify && (
                      <td className="px-4 py-3 text-right">
                        {!(r.verified || r.firmaCalidadOk) && (
                          <button
                            type="button"
                            onClick={() => setVerifyTarget(r)}
                            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#7C2D50] hover:bg-[#FDF2F6]"
                          >
                            Firmar
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <VerifyQualityModal record={verifyTarget} onClose={() => setVerifyTarget(null)} />
    </div>
  );
};
