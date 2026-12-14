import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  ShieldCheck,
  Sparkles,
  Thermometer,
  Wrench,
} from 'lucide-react';
import { useAppcc } from '../../context/AppccContext';
import {
  computeEquipmentCalibrations,
  computePendingCleaningTasks,
  inventoryByExpiry,
  RolePolicy,
  todayStr,
} from '../../services/domain';
import { VerifyQualityModal } from '../ui/VerifyQualityModal';
import { AppccRecord } from '../../types/appcc';

function lastNDays(n: number): string[] {
  const days: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
    );
  }
  return days;
}

export const DashboardModule: React.FC<{ mode: 'dashboard' | 'prod_supervision' }> = ({ mode }) => {
  const { db, session, setActiveMod, runDailyAlertCheck, notify } = useAppcc();
  const [verifyTarget, setVerifyTarget] = useState<AppccRecord | null>(null);
  const [scopeInstId, setScopeInstId] = useState<string>('ALL');
  const today = todayStr();
  const activeInsts = useMemo(() => db.instalaciones.filter((i) => i.active), [db.instalaciones]);
  const canVerify = RolePolicy.canVerifyAppcc(session);

  const scopedRecords = useMemo(
    () =>
      scopeInstId === 'ALL'
        ? db.records
        : db.records.filter((r) => !r.instalacionId || r.instalacionId === scopeInstId),
    [db.records, scopeInstId],
  );

  const scopeInstName =
    scopeInstId === 'ALL'
      ? 'Todas las sedes'
      : activeInsts.find((i) => i.id === scopeInstId)?.name || session?.instalacionName || 'Sede';

  const stats = useMemo(() => {
    const todayRecs = scopedRecords.filter((r) => r.fecha === today);
    const tempsToday = todayRecs.filter((r) => r.type === 'temperaturas' || r.type === 'temp_tienda');
    const tempsBad = tempsToday.filter((r) => r.conforme === 'No').length;
    const limpToday = todayRecs.filter((r) => r.type === 'limpieza' || r.type === 'limpieza_tienda');
    const closedOtIds = new Set(db.records.filter((r) => r.type === 'ot_cierre').map((c) => String(c.otId)));
    const openOts = scopedRecords.filter(
      (r) => r.type === 'ot' && !closedOtIds.has(r.id) && r.estado !== 'Cerrada' && r.estado !== 'Hecha',
    );
    const openNcs = scopedRecords.filter((r) => r.type === 'nc' && r.estado !== 'Cerrada');
    const critNcs = openNcs.filter((r) => r.gravedad === 'Crítica').length;
    const cadInv = inventoryByExpiry(scopedRecords, db.alertConfig.caducidadWarnDays || 7);

    const pendingVerify = scopedRecords
      .filter(
        (r) =>
          ['temperaturas', 'temp_tienda', 'limpieza', 'limpieza_tienda', 'ot_cierre', 'trazabilidad'].includes(
            r.type,
          ) && !r.verified && !r.firmaCalidadOk,
      )
      .slice(0, 8);

    const days7 = lastNDays(7);
    const series = days7.map((day) => {
      const dayRecs = scopedRecords.filter((r) => r.fecha === day);
      return {
        day: day.slice(5),
        temps: dayRecs.filter((r) => r.type === 'temperaturas' || r.type === 'temp_tienda').length,
        limp: dayRecs.filter((r) => r.type === 'limpieza' || r.type === 'limpieza_tienda').length,
        prod: dayRecs.filter((r) => ['trazabilidad', 'pesadas', 'ot_cierre'].includes(r.type)).length,
        nc: dayRecs.filter((r) => r.type === 'nc').length,
      };
    });

    const targetInsts =
      scopeInstId === 'ALL' ? activeInsts : activeInsts.filter((i) => i.id === scopeInstId);
    const cleaningDue = targetInsts.flatMap((inst) => {
      const zList = db.zonasByInst[inst.id] || [];
      const rType = inst.tipo === 'tienda' ? 'limpieza_tienda' : 'limpieza';
      return computePendingCleaningTasks(
        zList,
        db.zonasScheduleByInst?.[inst.id],
        db.records,
        inst.id,
        rType,
      )
        .filter((t) => t.dueStatus !== 'al_dia')
        .map((t) => ({ ...t, instName: inst.name }));
    });

    const calibrationDue = computeEquipmentCalibrations(
      db.equipos,
      db.records,
      scopeInstId === 'ALL' ? undefined : scopeInstId,
    ).filter((c) => c.dueStatus !== 'al_dia');

    return {
      todayCount: todayRecs.length,
      tempsToday: tempsToday.length,
      tempsBad,
      limpToday: limpToday.length,
      openOts,
      openNcs,
      critNcs,
      cadInv,
      pendingVerify,
      series,
      cleaningDue,
      calibrationDue,
    };
  }, [activeInsts, db.alertConfig.caducidadWarnDays, db.equipos, db.records, db.zonasByInst, db.zonasScheduleByInst, scopeInstId, scopedRecords, today]);

  const maxDayVal = Math.max(
    4,
    ...stats.series.map((s) => s.temps + s.limp + s.prod),
  );

  function handleAlertSweep() {
    const count = runDailyAlertCheck();
    if (count > 0) {
      notify(`Barrido completado: ${count} alerta(s) nueva(s) generada(s).`, 'warn');
    } else {
      notify('Barrido FEFO y certificados al día sin alertas nuevas.');
    }
  }

  return (
    <div className="space-y-6">
      {/* Header banner */}
      <div className="rounded-xl border border-stone-200 bg-white p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#7C2D50]">
            {mode === 'prod_supervision' ? 'Supervisión diaria de obrador' : 'Estado APPCC en tiempo real'}
          </p>
          <h3 className="text-xl font-bold text-zinc-900 mt-0.5">
            {scopeInstName} · {today}
          </h3>
          <p className="text-sm text-zinc-500 mt-0.5">
            Operario activo: <span className="font-medium text-zinc-800">{session?.operario}</span> ·{' '}
            <span className="tabular-nums">{stats.todayCount}</span> registros hoy
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {activeInsts.length > 1 && (
            <select
              value={scopeInstId}
              onChange={(e) => setScopeInstId(e.target.value)}
              aria-label="Filtrar resumen por instalación"
              className="h-11 rounded-xl border border-stone-300 bg-white px-3 text-xs sm:text-sm font-medium text-zinc-800 focus:border-[#7C2D50] focus:outline-none"
            >
              <option value="ALL">Todas las sedes ({activeInsts.length})</option>
              {activeInsts.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          )}
          {canVerify && (
            <button
              type="button"
              onClick={handleAlertSweep}
              className="touch-press h-11 rounded-xl border border-stone-300 bg-stone-50 px-3.5 text-xs sm:text-sm font-semibold text-zinc-800 hover:bg-stone-100 whitespace-nowrap"
            >
              Revisar FEFO hoy
            </button>
          )}
          {session?.mods.includes('temperaturas') && (
            <button
              type="button"
              onClick={() => setActiveMod('temperaturas')}
              className="touch-press h-11 rounded-xl border border-stone-300 bg-white px-4 text-xs sm:text-sm font-semibold text-zinc-700 hover:bg-stone-50 whitespace-nowrap"
            >
              Registrar frío
            </button>
          )}
          {session?.mods.includes('limpieza') && (
            <button
              type="button"
              onClick={() => setActiveMod('limpieza')}
              className="touch-press h-11 rounded-xl border border-stone-300 bg-white px-4 text-xs sm:text-sm font-semibold text-zinc-700 hover:bg-stone-50 whitespace-nowrap"
            >
              Limpieza
            </button>
          )}
          {session?.mods.includes('trazabilidad') && (
            <button
              type="button"
              onClick={() => setActiveMod('trazabilidad')}
              className="touch-press h-11 rounded-xl bg-[#7C2D50] px-4 text-xs sm:text-sm font-semibold text-white hover:bg-[#642340] whitespace-nowrap"
            >
              Nueva fabricación FIFO
            </button>
          )}
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => session?.mods.includes('temperaturas') && setActiveMod('temperaturas')}
          className="touch-press min-h-[96px] text-left rounded-xl border border-stone-200 bg-white p-4 hover:border-stone-300 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
            <span>Temperaturas hoy</span>
            <Thermometer className="h-4 w-4 text-zinc-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-zinc-900">
              {stats.tempsToday}
            </span>
            <span
              className={`text-xs font-semibold ${
                stats.tempsBad > 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {stats.tempsBad > 0 ? `${stats.tempsBad} fuera de límite` : 'Todas en rango'}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => session?.mods.includes('ot') && setActiveMod('ot')}
          className="text-left rounded-xl border border-stone-200 bg-white p-4 hover:border-stone-300 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
            <span>Órdenes abiertas</span>
            <ClipboardList className="h-4 w-4 text-zinc-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-zinc-900">
              {stats.openOts.length}
            </span>
            <span className="text-xs text-zinc-500">En curso / pendientes</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => session?.mods.includes('alertas') && setActiveMod('alertas')}
          className="text-left rounded-xl border border-stone-200 bg-white p-4 hover:border-stone-300 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
            <span>Alertas / NC abiertas</span>
            <AlertTriangle className={`h-4 w-4 ${stats.critNcs > 0 ? 'text-rose-600' : 'text-zinc-400'}`} />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                stats.openNcs.length > 0 ? 'text-rose-700' : 'text-zinc-900'
              }`}
            >
              {stats.openNcs.length}
            </span>
            <span className="text-xs text-zinc-500">
              {stats.critNcs > 0 ? `${stats.critNcs} crítica(s)` : 'Sin críticas'}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => session?.mods.includes('caducidades') && setActiveMod('caducidades')}
          className="text-left rounded-xl border border-stone-200 bg-white p-4 hover:border-stone-300 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
            <span>Caducidades FEFO</span>
            <CalendarClock className="h-4 w-4 text-zinc-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-zinc-900">
              {stats.cadInv.summary.caducados + stats.cadInv.summary.proximos}
            </span>
            <span className="text-xs text-amber-700 font-medium">
              {stats.cadInv.summary.caducados} cad. · {stats.cadInv.summary.proximos} próx.
            </span>
          </div>
        </button>
      </div>

      {/* Preventive Schedules: Periodic Cleaning & Equipment Calibration */}
      {(stats.cleaningDue.length > 0 || stats.calibrationDue.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-stone-200 bg-white p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500">
                <Sparkles className="h-3.5 w-3.5 text-[#7C2D50]" />
                <span>Plan de limpieza programada</span>
              </div>
              <div className="mt-1 text-sm font-bold text-zinc-900 tabular-nums">
                {stats.cleaningDue.length} zona(s) pendiente(s) o vencida(s)
              </div>
              <div className="text-xs text-zinc-500 truncate mt-0.5">
                {stats.cleaningDue.length > 0
                  ? stats.cleaningDue
                      .slice(0, 3)
                      .map((c) => `${c.zona} (${c.instName})`)
                      .join(' · ')
                  : 'Todas las zonas al día'}
              </div>
            </div>
            {session?.mods.includes('limpieza') && (
              <button
                type="button"
                onClick={() => setActiveMod('limpieza')}
                className="touch-compact shrink-0 rounded-lg border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-semibold text-[#7C2D50] hover:bg-[#FDF2F6]"
              >
                Abrir limpieza
              </button>
            )}
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500">
                <Wrench className="h-3.5 w-3.5 text-[#7C2D50]" />
                <span>Calibración periódica de equipos</span>
              </div>
              <div className="mt-1 text-sm font-bold text-zinc-900 tabular-nums">
                {stats.calibrationDue.length} equipo(s) pendiente(s) / próximo(s)
              </div>
              <div className="text-xs text-zinc-500 truncate mt-0.5">
                {stats.calibrationDue.length > 0
                  ? stats.calibrationDue
                      .slice(0, 3)
                      .map((c) => `${c.equipo.name} (${c.frecuencia})`)
                      .join(' · ')
                  : 'Todos los equipos calibrados'}
              </div>
            </div>
            {session?.mods.includes('equipos') && (
              <button
                type="button"
                onClick={() => setActiveMod('equipos')}
                className="touch-compact shrink-0 rounded-lg border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-semibold text-[#7C2D50] hover:bg-[#FDF2F6]"
              >
                Ver calibraciones
              </button>
            )}
          </div>
        </div>
      )}

      {/* 7-day SVG Chart & Open OTs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-stone-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h4 className="text-sm font-semibold text-zinc-900">Actividad APPCC · últimos 7 días</h4>
              <p className="text-xs text-zinc-500">Frío, limpieza y fabricación registrada</p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-zinc-600">
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#7C2D50] inline-block" /> Frío
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600 inline-block" /> Limpieza
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-500 inline-block" /> Producción
              </span>
            </div>
          </div>

          <div className="h-48 w-full">
            <svg viewBox="0 0 420 150" className="w-full h-full overflow-visible">
              {[0, 0.5, 1].map((ratio) => {
                const y = 120 - ratio * 100;
                return (
                  <g key={ratio}>
                    <line x1="24" y1={y} x2="412" y2={y} stroke="#E7E5E4" strokeDasharray="3 3" />
                    <text x="16" y={y + 4} textAnchor="end" className="fill-zinc-400 text-[10px] font-mono">
                      {Math.round(maxDayVal * ratio)}
                    </text>
                  </g>
                );
              })}

              {stats.series.map((s, idx) => {
                const xBase = 36 + idx * 54;
                const hTemps = (s.temps / maxDayVal) * 100;
                const hLimp = (s.limp / maxDayVal) * 100;
                const hProd = (s.prod / maxDayVal) * 100;
                return (
                  <g key={s.day}>
                    <rect
                      x={xBase}
                      y={120 - hTemps}
                      width="10"
                      height={Math.max(2, hTemps)}
                      rx="2"
                      fill="#7C2D50"
                    />
                    <rect
                      x={xBase + 12}
                      y={120 - hLimp}
                      width="10"
                      height={Math.max(2, hLimp)}
                      rx="2"
                      fill="#059669"
                    />
                    <rect
                      x={xBase + 24}
                      y={120 - hProd}
                      width="10"
                      height={Math.max(2, hProd)}
                      rx="2"
                      fill="#D97706"
                    />
                    <text
                      x={xBase + 17}
                      y="138"
                      textAnchor="middle"
                      className="fill-zinc-500 text-[10px] font-mono"
                    >
                      {s.day}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Open OTs & Alerts */}
        <div className="lg:col-span-5 rounded-xl border border-stone-200 bg-white p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h4 className="text-sm font-semibold text-zinc-900">Órdenes activas en obrador</h4>
            {session?.mods.includes('ot') && (
              <button
                type="button"
                onClick={() => setActiveMod('ot')}
                className="text-xs font-semibold text-[#7C2D50] hover:underline flex items-center gap-1"
              >
                <span>Ver todas</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>
          {stats.openOts.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-6 text-center text-xs text-zinc-500">
              <CheckCircle2 className="h-7 w-7 text-emerald-600 mb-2" />
              No hay órdenes de trabajo pendientes.
            </div>
          ) : (
            <div className="divide-y divide-stone-200">
              {stats.openOts.slice(0, 4).map((ot) => (
                <div key={ot.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-zinc-900 truncate">
                      {String(ot.titulo || ot.producto)}
                    </div>
                    <div className="text-xs text-zinc-500">
                      {String(ot.producto)} · <span className="font-mono tabular-nums">{String(ot.cantidad ?? '—')} {String(ot.ud || 'ud')}</span>
                    </div>
                  </div>
                  <span className="text-xs font-medium text-amber-700 shrink-0">
                    {String(ot.estado || 'Pendiente')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Pending 2nd signature Calidad */}
      <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#7C2D50]" />
            <h4 className="text-sm font-semibold text-zinc-900">
              Pendientes de 2ª firma de verificación (Calidad)
            </h4>
          </div>
          <span className="text-xs font-mono tabular-nums text-zinc-500">
            {stats.pendingVerify.length} registros
          </span>
        </div>

        {stats.pendingVerify.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-500">
            Todos los registros operativos recientes cuentan con 2ª firma de Calidad.
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-stone-200">
              {stats.pendingVerify.map((r) => (
                <div key={r.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-mono tabular-nums text-zinc-500">
                      {r.fecha} {r.hora || ''} · {r.instalacionName || 'Sede'}
                    </div>
                    <div className="text-sm font-semibold text-zinc-900 truncate">
                      {String(r.punto || r.zona || r.producto || r.titulo || '—')}
                      {r.valor != null ? ` (${String(r.valor)} °C)` : ''}
                    </div>
                    <div className="text-xs text-zinc-500 capitalize">
                      {r.type.replace('_', ' ')} · 1ª firma: {r.firmadoPor || r.registradoPor}
                    </div>
                  </div>
                  <div className="shrink-0">
                    {canVerify ? (
                      <button
                        type="button"
                        onClick={() => setVerifyTarget(r)}
                        className="touch-press min-h-[40px] rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#7C2D50]"
                      >
                        Firmar
                      </button>
                    ) : (
                      <span className="text-xs text-amber-700 font-medium">Pendiente</span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-stone-50 text-xs font-semibold text-zinc-500 border-b border-stone-200">
                  <tr>
                    <th className="px-4 py-2.5">Fecha</th>
                    <th className="px-4 py-2.5">Sede</th>
                    <th className="px-4 py-2.5">Control</th>
                    <th className="px-4 py-2.5">Detalle</th>
                    <th className="px-4 py-2.5">1ª Firma</th>
                    <th className="px-4 py-2.5 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {stats.pendingVerify.map((r) => (
                    <tr key={r.id} className="hover:bg-stone-50/70">
                      <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-zinc-600">
                        {r.fecha} {r.hora || ''}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-zinc-600">{r.instalacionName || '—'}</td>
                      <td className="px-4 py-2.5 font-medium text-zinc-900 capitalize">{r.type.replace('_', ' ')}</td>
                      <td className="px-4 py-2.5 text-zinc-700">
                        {String(r.punto || r.zona || r.producto || r.titulo || '—')}
                        {r.valor != null ? ` (${String(r.valor)} °C)` : ''}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-zinc-600">{r.firmadoPor || r.registradoPor}</td>
                      <td className="px-4 py-2.5 text-right">
                        {canVerify ? (
                          <button
                            type="button"
                            onClick={() => setVerifyTarget(r)}
                            className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#7C2D50] hover:bg-[#FDF2F6]"
                          >
                            Firmar Calidad
                          </button>
                        ) : (
                          <span className="text-xs text-amber-700">Pendiente Calidad</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <VerifyQualityModal record={verifyTarget} onClose={() => setVerifyTarget(null)} />
    </div>
  );
};
