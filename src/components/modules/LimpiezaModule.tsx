import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Search, ShieldCheck } from 'lucide-react';
import { useAppcc } from '../../context/AppccContext';
import { computePendingCleaningTasks, nowTimeStr, RolePolicy, todayStr } from '../../services/domain';
import { AppccRecord, CleaningFrequency } from '../../types/appcc';
import { SignOffBlock } from '../ui/SignOffBlock';
import { VerifyQualityModal } from '../ui/VerifyQualityModal';

const FREQ_LABELS: Record<CleaningFrequency, string> = {
  turno: 'Por turno',
  diaria: 'Diaria',
  semanal: 'Semanal',
  mensual: 'Mensual',
};

const PRODUCTOS_LIMPIEZA = [
  'Desinfectante alimentario QAC',
  'Detergente enzimático neutro',
  'Desengrasante alcalino hornos',
  'Hipoclorito sódico diluido',
  'Alcohol isopropílico 70°',
  'Agua caliente + vapor',
];

export const LimpiezaModule: React.FC<{ isTienda?: boolean }> = ({ isTienda = false }) => {
  const { db, session, addRecord, notify, touchMode } = useAppcc();
  const recordType = isTienda ? 'limpieza_tienda' : 'limpieza';
  const readOnly = RolePolicy.isReadOnlyForModule(isTienda ? 'limpieza_tienda' : 'limpieza', session);
  const canVerify = RolePolicy.canVerifyAppcc(session);

  const activeInsts = db.instalaciones.filter((i) => i.active);
  const [instId, setInstId] = useState<string>(session?.instalacionId || activeInsts[0]?.id || 'inst_ventilla');

  useEffect(() => {
    if (session?.instalacionId && activeInsts.some((i) => i.id === session.instalacionId)) {
      setInstId(session.instalacionId);
    }
  }, [session?.instalacionId]);

  const zonas = useMemo(
    () => db.zonasByInst[instId] ?? ['Obrador', 'Cámaras', 'Utensilios', 'Suelos', 'Baños'],
    [db.zonasByInst, instId],
  );

  const [zona, setZona] = useState<string>(zonas[0] || '');
  const [productoLimpieza, setProductoLimpieza] = useState<string>(PRODUCTOS_LIMPIEZA[0]);
  const [resultado, setResultado] = useState<'Conforme' | 'No conforme' | 'Pendiente crítico'>('Conforme');
  const [fecha, setFecha] = useState<string>(todayStr());
  const [hora, setHora] = useState<string>(nowTimeStr());
  const [obs, setObs] = useState<string>('');
  const [signOperario, setSignOperario] = useState<string>(session?.operario || '');
  const [signPin, setSignPin] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [verifyTarget, setVerifyTarget] = useState<AppccRecord | null>(null);
  const [saving, setSaving] = useState(false);

  const dueTasks = useMemo(
    () =>
      computePendingCleaningTasks(
        zonas,
        db.zonasScheduleByInst?.[instId],
        db.records,
        instId,
        isTienda ? 'limpieza_tienda' : 'limpieza',
      ),
    [db.records, db.zonasScheduleByInst, instId, isTienda, zonas],
  );

  const dueMap = useMemo(() => new Map(dueTasks.map((t) => [t.zona, t])), [dueTasks]);
  const pendingDueTasks = useMemo(() => dueTasks.filter((t) => t.dueStatus !== 'al_dia'), [dueTasks]);

  useEffect(() => {
    if (zonas.length && !zonas.includes(zona)) {
      setZona(zonas[0]);
    } else if (!zonas.length) {
      setZona('');
    }
  }, [zona, zonas]);

  const history = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.records
      .filter((r) => r.type === recordType || (!isTienda && r.type === 'limpieza'))
      .filter((r) => {
        if (!q) return true;
        return `${r.zona || ''} ${r.productoLimpieza || ''} ${r.instalacionName || ''} ${r.fecha}`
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
    if (!zona) {
      notify('Selecciona una zona de limpieza.', 'error');
      return;
    }
    if (resultado !== 'Conforme' && !obs.trim()) {
      notify('Indica en observaciones el motivo o medida aplicada.', 'error');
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
          zona,
          productoLimpieza,
          resultado,
          obs: obs.trim(),
        },
        {
          signOffOperario: signOperario,
          signOffPin: signPin,
        },
      );
      notify(`Limpieza registrada: ${zona} (${resultado})`);
      setObs('');
      setSignPin('');
      setHora(nowTimeStr());
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al registrar limpieza', 'error');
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
                {isTienda ? 'Limpieza e higiene en tienda' : 'Plan de limpieza y desinfección'}
              </h3>
              <p className="text-xs text-zinc-500">
                Marca la zona higienizada de la sede seleccionada. Los resultados no conformes abren NC automática.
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

          {pendingDueTasks.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-950">
                <span className="inline-flex items-center gap-1.5">
                  <CalendarClock className="h-4 w-4 text-amber-700" />
                  <span>
                    Zonas pendientes o vencidas hoy ({pendingDueTasks.length})
                  </span>
                </span>
                <span className="text-[11px] font-normal text-amber-800">Toca para seleccionar</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {pendingDueTasks.map((t) => (
                  <button
                    key={t.zona}
                    type="button"
                    onClick={() => setZona(t.zona)}
                    className={`touch-compact rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      zona === t.zona
                        ? 'border-[#7C2D50] bg-[#7C2D50] text-white'
                        : t.dueStatus === 'vencida'
                          ? 'border-rose-300 bg-white text-rose-800 hover:bg-rose-50'
                          : 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
                    }`}
                  >
                    {t.zona} · {FREQ_LABELS[t.frecuencia]}
                    {t.dueStatus === 'vencida' ? ' (Vencida)' : ' (Hoy)'}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2">
              Zona de limpieza ({zonas.length})
            </label>
            {zonas.length === 0 ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
                No hay zonas configuradas para esta sede. Calidad puede añadirlas en Modificaciones → Zonas de limpieza.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                {zonas.map((z) => {
                  const active = z === zona;
                  const info = dueMap.get(z);
                  return (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setZona(z)}
                      className={`touch-press min-h-[56px] rounded-xl border px-3.5 py-2 text-left transition-colors ${
                        active
                          ? 'border-[#7C2D50] bg-[#7C2D50] text-white'
                          : 'border-stone-200 bg-stone-50 text-zinc-800 hover:bg-stone-100'
                      }`}
                    >
                      <div className="text-sm font-semibold truncate">{z}</div>
                      <div
                        className={`text-[11px] mt-0.5 flex items-center justify-between gap-1 ${
                          active
                            ? 'text-white/85'
                            : info?.dueStatus === 'vencida'
                              ? 'text-rose-700 font-medium'
                              : info?.dueStatus === 'pendiente_hoy'
                                ? 'text-amber-700 font-medium'
                                : 'text-emerald-700'
                        }`}
                      >
                        <span>{info ? FREQ_LABELS[info.frecuencia] : 'Diaria'}</span>
                        <span>
                          {info?.dueStatus === 'vencida'
                            ? 'Vencida'
                            : info?.dueStatus === 'pendiente_hoy'
                              ? 'Hoy'
                              : 'Al día'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-5">
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">Producto / método utilizado</label>
              <select
                value={productoLimpieza}
                onChange={(e) => setProductoLimpieza(e.target.value)}
                className="w-full h-12 rounded-xl border border-stone-300 bg-white px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
              >
                {PRODUCTOS_LIMPIEZA.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-4">
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">Resultado higiénico</label>
              <div className="grid grid-cols-3 gap-2">
                {(['Conforme', 'No conforme', 'Pendiente crítico'] as const).map((opt) => {
                  const active = resultado === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setResultado(opt)}
                      className={`touch-press min-h-[48px] rounded-xl border px-2 text-xs font-semibold transition-colors ${
                        active
                          ? opt === 'Conforme'
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : opt === 'No conforme'
                              ? 'border-rose-600 bg-rose-600 text-white'
                              : 'border-amber-600 bg-amber-600 text-white'
                          : 'border-stone-200 bg-stone-50 text-zinc-700 hover:bg-stone-100'
                      }`}
                    >
                      {opt === 'Pendiente crítico' ? 'Pendiente' : opt}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-3 grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Fecha</label>
                <input
                  type="date"
                  required
                  value={fecha}
                  onChange={(e) => setFecha(e.target.value)}
                  className="w-full h-12 rounded-xl border border-stone-300 bg-white px-2 text-xs font-mono tabular-nums focus:border-[#7C2D50] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Hora</label>
                <input
                  type="time"
                  required
                  value={hora}
                  onChange={(e) => setHora(e.target.value)}
                  className="w-full h-12 rounded-xl border border-stone-300 bg-white px-2 text-xs font-mono tabular-nums focus:border-[#7C2D50] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Observaciones {resultado !== 'Conforme' && <span className="text-rose-600">*</span>}
            </label>
            <textarea
              rows={2}
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              placeholder="Superficies revisadas, aclarado o acción correctora si no conforme"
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
              disabled={saving || !zona}
              className={`touch-press w-full sm:w-auto rounded-xl bg-[#7C2D50] px-6 font-semibold text-white hover:bg-[#642340] disabled:opacity-50 ${
                touchMode ? 'h-13 text-base' : 'h-11 text-sm'
              }`}
            >
              {saving ? 'Guardando…' : 'Registrar limpieza'}
            </button>
          </div>
        </form>
      ) : (
        <div className="rounded-xl border border-stone-200 bg-white p-4 text-sm text-zinc-600 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#7C2D50]" />
          <span>Supervisión de limpieza y firma de verificación de Calidad.</span>
        </div>
      )}

      <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h4 className="text-sm font-semibold text-zinc-900">Historial de limpieza</h4>
          <div className="relative w-full sm:w-64">
            <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-3" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar zona, producto…"
              className="w-full h-10 rounded-xl border border-stone-200 pl-9 pr-3 text-xs focus:border-[#7C2D50] focus:outline-none"
            />
          </div>
        </div>

        {/* Mobile Touch Cards */}
        <div className="md:hidden divide-y divide-stone-200">
          {history.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-zinc-500">
              Sin registros de limpieza todavía.
            </div>
          ) : (
            history.map((r) => (
              <div key={r.id} className="p-4 flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-mono tabular-nums text-zinc-500">
                    {r.fecha} {r.hora || ''} · {r.instalacionName || '—'}
                  </div>
                  <div className="text-sm font-bold text-zinc-900">{String(r.zona || '—')}</div>
                  <div className="text-xs text-zinc-600 truncate">{String(r.productoLimpieza || '—')}</div>
                  <div className="text-xs text-zinc-500">Op: {r.firmadoPor || r.registradoPor}</div>
                </div>
                <div className="text-right shrink-0 space-y-1.5">
                  <div
                    className={`text-xs font-semibold ${
                      r.resultado === 'Conforme' ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {String(r.resultado || 'Conforme')}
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

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-stone-50 text-xs font-semibold text-zinc-500 border-b border-stone-200">
              <tr>
                <th className="px-4 py-2.5">Fecha</th>
                <th className="px-4 py-2.5">Sede</th>
                <th className="px-4 py-2.5">Zona</th>
                <th className="px-4 py-2.5">Producto</th>
                <th className="px-4 py-2.5">Resultado</th>
                <th className="px-4 py-2.5">1ª / 2ª Firma</th>
                {canVerify && <th className="px-4 py-2.5 text-right">Verif.</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-zinc-500">
                    Sin registros de limpieza todavía.
                  </td>
                </tr>
              ) : (
                history.map((r) => (
                  <tr key={r.id} className="hover:bg-stone-50/70">
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-zinc-600">
                      {r.fecha} {r.hora || ''}
                    </td>
                    <td className="px-4 py-3 text-zinc-700">{r.instalacionName || '—'}</td>
                    <td className="px-4 py-3 font-medium text-zinc-900">{String(r.zona || '—')}</td>
                    <td className="px-4 py-3 text-xs text-zinc-600">{String(r.productoLimpieza || '—')}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs font-semibold ${
                          r.resultado === 'Conforme' ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {String(r.resultado || 'Conforme')}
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
