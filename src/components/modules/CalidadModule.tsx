import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  Award,
  Bug,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Droplets,
  FileSpreadsheet,
  GraduationCap,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
  WheatOff,
  X,
} from 'lucide-react';
import { useAppcc } from '../../context/AppccContext';
import { AUDITORIA_BLOCKS, CHECKLIST_ITEMS, TYPE_LABELS } from '../../data/seed';
import { assessNcSeverity, RolePolicy, todayStr } from '../../services/domain';
import { exportRecordsCsv } from '../../services/storage';
import { AppccRecord, RecordType } from '../../types/appcc';
import { SignOffBlock } from '../ui/SignOffBlock';
import { VerifyQualityModal } from '../ui/VerifyQualityModal';

type CalidadMode =
  | 'alertas'
  | 'nc'
  | 'checklist'
  | 'gluten'
  | 'proveedores'
  | 'agua'
  | 'plagas'
  | 'formacion'
  | 'auditoria'
  | 'informes';

export const CalidadModule: React.FC<{ mode: CalidadMode }> = ({ mode }) => {
  const { db, session, addRecord, updateRecord, runDailyAlertCheck, notify } = useAppcc();
  const readOnly = RolePolicy.isReadOnlyForModule(mode, session);
  const canVerify = RolePolicy.canVerifyAppcc(session);

  const [search, setSearch] = useState('');
  const [verifyTarget, setVerifyTarget] = useState<AppccRecord | null>(null);
  const [saving, setSaving] = useState(false);

  // Common sign-off
  const [signOperario, setSignOperario] = useState(session?.operario || '');
  const [signPin, setSignPin] = useState('');

  // --- NC & Alertas state ---
  const [ncFilter, setNcFilter] = useState<'all' | 'Abierta' | 'En curso' | 'Cerrada'>('all');
  const [ncTitulo, setNcTitulo] = useState('');
  const [ncOrigen, setNcOrigen] = useState('Proceso / Obrador');
  const [ncDesc, setNcDesc] = useState('');
  const [ncPorque1, setNcPorque1] = useState('');
  const [ncPorque2, setNcPorque2] = useState('');
  const [ncPorque3, setNcPorque3] = useState('');
  const [ncPorque4, setNcPorque4] = useState('');
  const [ncPorque5, setNcPorque5] = useState('');
  const [ncCausaRaiz, setNcCausaRaiz] = useState('');
  const [ncAccion, setNcAccion] = useState('');
  const [ncAsignado, setNcAsignado] = useState(db.alertConfig.assignTo || 'Elena Torres');
  // Severity test
  const [sevSeg, setSevSeg] = useState<'no' | 'parcial' | 'si'>('parcial');
  const [sevExt, setSevExt] = useState<'no' | 'parcial' | 'si'>('no');
  const [sevRep, setSevRep] = useState<'no' | 'si'>('no');
  const [sevCli, setSevCli] = useState<'no' | 'parcial' | 'si'>('no');
  const sevEval = useMemo(
    () =>
      assessNcSeverity({
        seguridadAlimentaria: sevSeg,
        extension: sevExt,
        repeticion: sevRep,
        cliente: sevCli,
      }),
    [sevCli, sevExt, sevRep, sevSeg],
  );

  // CAPA close modal
  const [capaTarget, setCapaTarget] = useState<AppccRecord | null>(null);
  const [capaAccion, setCapaAccion] = useState('');
  const [capaResponsable, setCapaResponsable] = useState(session?.operario || 'Elena Torres');
  const [capaFechaVerif, setCapaFechaVerif] = useState(todayStr());
  const [capaEficaz, setCapaEficaz] = useState<'Sí' | 'Pendiente seguimiento'>('Sí');
  const [cierreNota, setCierreNota] = useState('');

  // --- Checklist 12 puntos ---
  const [chkTurno, setChkTurno] = useState<'Mañana' | 'Tarde'>('Mañana');
  const [chkTipo, setChkTipo] = useState<'Apertura' | 'Cierre'>('Apertura');
  const [chkObs, setChkObs] = useState('');
  const [chkAnswers, setChkAnswers] = useState<Record<string, 'OK' | 'No OK' | 'N/A'>>(() =>
    Object.fromEntries(CHECKLIST_ITEMS.map((i) => [i.k, 'OK'])),
  );

  // --- Gluten ---
  const [gluZona, setGluZona] = useState('Obrador');
  const [gluTipo, setGluTipo] = useState('Análisis / test');
  const [gluResultado, setGluResultado] = useState<'Conforme' | 'No conforme'>('Conforme');
  const [gluProd, setGluProd] = useState('');
  const [gluObs, setGluObs] = useState('');

  // --- Proveedores ---
  const [provNombre, setProvNombre] = useState('');
  const [provMateria, setProvMateria] = useState('');
  const [provCert, setProvCert] = useState('FACE / Sin Gluten < 20 ppm');
  const [provCad, setProvCad] = useState('');
  const [provEstado, setProvEstado] = useState<'Homologado' | 'En revisión' | 'Suspendido'>('Homologado');
  const [provObs, setProvObs] = useState('');

  // --- Agua ---
  const [aguaPunto, setAguaPunto] = useState('Grifo obrador central');
  const [aguaCloro, setAguaCloro] = useState('0.5');
  const [aguaPh, setAguaPh] = useState('7.2');
  const [aguaRes, setAguaRes] = useState<'Conforme' | 'No conforme'>('Conforme');
  const [aguaObs, setAguaObs] = useState('');

  // --- Plagas ---
  const [plagaEmpresa, setPlagaEmpresa] = useState('Control DDD Madrid');
  const [plagaTipo, setPlagaTipo] = useState('Revisión mensual cebos e insectocaptores');
  const [plagaHallazgo, setPlagaHallazgo] = useState<'Sin incidencias' | 'Incidencia menor' | 'Actividad detectada'>('Sin incidencias');
  const [plagaObs, setPlagaObs] = useState('');

  // --- Formacion ---
  const [formCurso, setFormCurso] = useState('Manipulación de alimentos y control de alérgenos SG');
  const [formAsistentes, setFormAsistentes] = useState('');
  const [formImp, setFormImp] = useState('Elena Torres');
  const [formHoras, setFormHoras] = useState('2');
  const [formObs, setFormObs] = useState('');

  // --- Auditoria 5 bloques ---
  const [audAlcance, setAudAlcance] = useState('Obrador Ventilla — Auditoría interna APPCC');
  const [audObs, setAudObs] = useState('');
  const [audAnswers, setAudAnswers] = useState<Record<string, 'OK' | 'No OK' | 'N/A'>>(() => {
    const obj: Record<string, 'OK' | 'No OK' | 'N/A'> = {};
    for (const blk of AUDITORIA_BLOCKS) {
      for (const it of blk.items) obj[it.k] = 'OK';
    }
    return obj;
  });

  // --- Informes Sanidad ---
  const [repType, setRepType] = useState<RecordType | 'all'>('all');
  const [repFrom, setRepFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [repTo, setRepTo] = useState(todayStr());

  const openAlerts = useMemo(
    () => db.records.filter((r) => r.type === 'nc' && r.estado !== 'Cerrada'),
    [db.records],
  );

  const filteredNcs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.records
      .filter((r) => r.type === 'nc')
      .filter((r) => (ncFilter === 'all' ? true : r.estado === ncFilter))
      .filter((r) =>
        !q
          ? true
          : `${r.titulo || ''} ${r.origen || ''} ${r.gravedad || ''} ${r.asignadoA || ''}`
              .toLowerCase()
              .includes(q),
      );
  }, [db.records, ncFilter, search]);

  function openCapaModal(nc: AppccRecord) {
    setCapaTarget(nc);
    setCapaAccion(String(nc.accion || ''));
    setCapaResponsable(String(nc.asignadoA || session?.operario || 'Elena Torres'));
    setCapaFechaVerif(todayStr());
    setCapaEficaz('Sí');
    setCierreNota('');
  }

  async function handleCloseCapa(e: React.FormEvent) {
    e.preventDefault();
    if (!capaTarget) return;
    if (!capaAccion.trim()) {
      notify('Describe la acción correctora aplicada antes de cerrar la NC.', 'error');
      return;
    }
    await updateRecord(capaTarget.id, {
      estado: 'Cerrada',
      accion: capaAccion.trim(),
      capaAccion: capaAccion.trim(),
      capaResponsable: capaResponsable.trim(),
      capaFechaVerif,
      capaEficaz,
      cierreNota: cierreNota.trim(),
      cerradaPor: session?.operario || 'Calidad',
      fechaCierre: todayStr(),
    });
    notify(`No Conformidad cerrada con CAPA: ${String(capaTarget.titulo)}`);
    setCapaTarget(null);
  }

  // --- RENDER: ALERTAS ---
  if (mode === 'alertas') {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-stone-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-zinc-900">Cola de alertas PCC / PRP activas</h3>
            <p className="text-xs text-zinc-500">
              Desvíos detectados automáticamente en temperaturas, pesadas, recepciones, limpieza, gluten y caducidades.
            </p>
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={() => runDailyAlertCheck()}
              className="h-10 inline-flex items-center gap-2 rounded-xl bg-[#7C2D50] px-4 text-xs font-semibold text-white hover:bg-[#642340]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Ejecutar barrido diario
            </button>
          )}
        </div>

        <div className="space-y-3">
          {openAlerts.length === 0 ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-8 text-center">
              <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto mb-2" />
              <div className="text-sm font-semibold text-emerald-900">Sin alertas abiertas en planta</div>
              <p className="text-xs text-emerald-700 mt-1">
                Todos los puntos críticos de control están dentro de especificaciones.
              </p>
            </div>
          ) : (
            openAlerts.map((nc) => (
              <div
                key={nc.id}
                className="rounded-xl border border-stone-200 bg-white p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`font-bold ${
                        nc.gravedad === 'Crítica'
                          ? 'text-rose-700'
                          : nc.gravedad === 'Mayor'
                            ? 'text-amber-700'
                            : 'text-zinc-700'
                      }`}
                    >
                      {String(nc.gravedad || 'Mayor')}
                    </span>
                    <span className="text-zinc-300">·</span>
                    <span className="font-mono text-zinc-500">{nc.fecha}</span>
                    <span className="text-zinc-300">·</span>
                    <span className="text-zinc-600">{String(nc.origen || 'APPCC')}</span>
                    <span className="text-zinc-300">·</span>
                    <span className="font-semibold text-[#7C2D50]">{String(nc.estado || 'Abierta')}</span>
                  </div>
                  <div className="text-sm font-bold text-zinc-900">{String(nc.titulo)}</div>
                  <p className="text-xs text-zinc-600">{String(nc.desc || '')}</p>
                  {Boolean(nc.asignadoA) && (
                    <div className="text-xs text-zinc-500">Responsable: {String(nc.asignadoA)}</div>
                  )}
                </div>

                {!readOnly && (
                  <div className="flex items-center gap-2 shrink-0">
                    {nc.estado === 'Abierta' && (
                      <button
                        type="button"
                        onClick={() => updateRecord(nc.id, { estado: 'En curso' })}
                        className="h-9 rounded-lg border border-stone-300 bg-white px-3 text-xs font-semibold text-zinc-700 hover:bg-stone-50"
                      >
                        Marcar en curso
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openCapaModal(nc)}
                      className="h-9 rounded-lg bg-[#7C2D50] px-3.5 text-xs font-semibold text-white hover:bg-[#642340]"
                    >
                      Cerrar con CAPA
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* CAPA Modal */}
        {capaTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
            <form
              onSubmit={handleCloseCapa}
              className="w-full max-w-lg rounded-xl border border-stone-200 bg-white p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h4 className="text-base font-bold text-zinc-900">Cierre CAPA de No Conformidad</h4>
                  <p className="text-xs text-zinc-500">{String(capaTarget.titulo)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setCapaTarget(null)}
                  className="rounded-lg p-1 text-zinc-500 hover:bg-stone-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Acción correctora aplicada *</label>
                <textarea
                  rows={3}
                  required
                  value={capaAccion}
                  onChange={(e) => setCapaAccion(e.target.value)}
                  placeholder="Describe la contención y solución definitiva"
                  className="w-full rounded-lg border border-stone-300 p-2.5 text-sm focus:border-[#7C2D50] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Responsable</label>
                  <input
                    type="text"
                    value={capaResponsable}
                    onChange={(e) => setCapaResponsable(e.target.value)}
                    className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Fecha verif.</label>
                  <input
                    type="date"
                    value={capaFechaVerif}
                    onChange={(e) => setCapaFechaVerif(e.target.value)}
                    className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">¿Eficaz?</label>
                  <select
                    value={capaEficaz}
                    onChange={(e) => setCapaEficaz(e.target.value as 'Sí' | 'Pendiente seguimiento')}
                    className="w-full h-10 rounded-lg border border-stone-300 bg-white px-2 text-sm"
                  >
                    <option value="Sí">Sí, verificada</option>
                    <option value="Pendiente seguimiento">Pendiente seguimiento</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Nota de cierre</label>
                <input
                  type="text"
                  value={cierreNota}
                  onChange={(e) => setCierreNota(e.target.value)}
                  placeholder="Opcional: evidencia o lote comprobado"
                  className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCapaTarget(null)}
                  className="h-10 rounded-lg border border-stone-300 px-4 text-sm font-medium text-zinc-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="h-10 rounded-lg bg-[#7C2D50] px-5 text-sm font-semibold text-white hover:bg-[#642340]"
                >
                  Cerrar NC
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // --- RENDER: NO CONFORMIDADES (NC) ---
  if (mode === 'nc') {
    const handleCreateNc = async (e: React.FormEvent) => {
      e.preventDefault();
      if (readOnly) return;
      if (!ncTitulo.trim()) {
        notify('El título de la No Conformidad es obligatorio.', 'error');
        return;
      }
      setSaving(true);
      try {
        await addRecord('nc', {
          fecha: todayStr(),
          titulo: ncTitulo.trim(),
          origen: ncOrigen,
          desc: ncDesc.trim(),
          gravedad: sevEval.gravedad,
          severidadScore: sevEval.score,
          porque1: ncPorque1.trim(),
          porque2: ncPorque2.trim(),
          porque3: ncPorque3.trim(),
          porque4: ncPorque4.trim(),
          porque5: ncPorque5.trim(),
          causaRaiz: ncCausaRaiz.trim(),
          accion: ncAccion.trim(),
          asignadoA: ncAsignado.trim(),
          estado: 'Abierta',
        });
        notify(`NC registrada (${sevEval.gravedad})`);
        setNcTitulo('');
        setNcDesc('');
        setNcPorque1('');
        setNcPorque2('');
        setNcPorque3('');
        setNcPorque4('');
        setNcPorque5('');
        setNcCausaRaiz('');
        setNcAccion('');
      } finally {
        setSaving(false);
      }
    };

    const useLastWhy = () => {
      const last = [ncPorque5, ncPorque4, ncPorque3, ncPorque2, ncPorque1].find((x) => x.trim().length > 0);
      if (last) setNcCausaRaiz(last.trim());
    };

    return (
      <div className="space-y-6">
        {!readOnly && (
          <form onSubmit={handleCreateNc} className="rounded-xl border border-stone-200 bg-white p-5 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-bold text-zinc-900">Nueva No Conformidad y Análisis 5 Porqués</h3>
                <p className="text-xs text-zinc-500">
                  Calcula la gravedad objetiva y documenta la causa raíz y acción correctora (CAPA).
                </p>
              </div>
              <AlertOctagon className="h-5 w-5 text-[#7C2D50]" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              <div className="sm:col-span-6">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Título de la incidencia *</label>
                <input
                  type="text"
                  required
                  value={ncTitulo}
                  onChange={(e) => setNcTitulo(e.target.value)}
                  placeholder="Ej. Envase deteriorado en recepción harina"
                  className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Origen</label>
                <select
                  value={ncOrigen}
                  onChange={(e) => setNcOrigen(e.target.value)}
                  className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm"
                >
                  <option value="Proceso / Obrador">Proceso / Obrador</option>
                  <option value="Temperatura">Temperatura</option>
                  <option value="Limpieza">Limpieza</option>
                  <option value="Recepción">Recepción MP</option>
                  <option value="Sin gluten">Sin gluten</option>
                  <option value="Cliente / Tienda">Cliente / Tienda</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Asignada a</label>
                <input
                  type="text"
                  value={ncAsignado}
                  onChange={(e) => setNcAsignado(e.target.value)}
                  className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">Descripción de los hechos</label>
              <textarea
                rows={2}
                value={ncDesc}
                onChange={(e) => setNcDesc(e.target.value)}
                placeholder="Qué se observó, lote o equipo afectado, cantidad retenida…"
                className="w-full rounded-lg border border-stone-300 p-2.5 text-sm focus:border-[#7C2D50] focus:outline-none"
              />
            </div>

            {/* 4-question Severity Test */}
            <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-600">
                  Evaluación de gravedad (4 preguntas)
                </span>
                <span
                  className={`text-xs font-bold ${
                    sevEval.gravedad === 'Crítica'
                      ? 'text-rose-700'
                      : sevEval.gravedad === 'Mayor'
                        ? 'text-amber-700'
                        : 'text-zinc-700'
                  }`}
                >
                  {sevEval.gravedad} ({sevEval.score} pts) · {sevEval.mensaje}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-zinc-700 mb-1">¿Riesgo seguridad alimentaria?</label>
                  <select
                    value={sevSeg}
                    onChange={(e) => setSevSeg(e.target.value as 'no' | 'parcial' | 'si')}
                    className="w-full h-9 rounded-lg border border-stone-300 bg-white px-2"
                  >
                    <option value="no">No</option>
                    <option value="parcial">Posible / parcial</option>
                    <option value="si">Sí, directo</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-zinc-700 mb-1">¿Alcance / lotes afectados?</label>
                  <select
                    value={sevExt}
                    onChange={(e) => setSevExt(e.target.value as 'no' | 'parcial' | 'si')}
                    className="w-full h-9 rounded-lg border border-stone-300 bg-white px-2"
                  >
                    <option value="no">Puntual</option>
                    <option value="parcial">Varios lotes</option>
                    <option value="si">Amplio / planta</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-zinc-700 mb-1">¿Reincidente?</label>
                  <select
                    value={sevRep}
                    onChange={(e) => setSevRep(e.target.value as 'no' | 'si')}
                    className="w-full h-9 rounded-lg border border-stone-300 bg-white px-2"
                  >
                    <option value="no">Primera vez</option>
                    <option value="si">Repetida</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-zinc-700 mb-1">¿Afecta cliente / Sanidad?</label>
                  <select
                    value={sevCli}
                    onChange={(e) => setSevCli(e.target.value as 'no' | 'parcial' | 'si')}
                    className="w-full h-9 rounded-lg border border-stone-300 bg-white px-2"
                  >
                    <option value="no">Detección interna</option>
                    <option value="parcial">Reclamación tienda</option>
                    <option value="si">Cliente / Autoridad</option>
                  </select>
                </div>
              </div>
            </div>

            {/* 5 Whys */}
            <div className="rounded-xl border border-stone-200 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-600">
                  Análisis 5 Porqués
                </span>
                <button
                  type="button"
                  onClick={useLastWhy}
                  className="text-xs font-semibold text-[#7C2D50] hover:underline"
                >
                  Usar último porqué como causa raíz
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                {[
                  ['1. ¿Por qué?', ncPorque1, setNcPorque1],
                  ['2. ¿Por qué?', ncPorque2, setNcPorque2],
                  ['3. ¿Por qué?', ncPorque3, setNcPorque3],
                  ['4. ¿Por qué?', ncPorque4, setNcPorque4],
                  ['5. ¿Por qué?', ncPorque5, setNcPorque5],
                ].map(([ph, val, setter]) => (
                  <input
                    key={ph as string}
                    type="text"
                    value={val as string}
                    onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                    placeholder={ph as string}
                    className="h-9 rounded-lg border border-stone-300 px-2.5 text-xs focus:border-[#7C2D50] focus:outline-none"
                  />
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <input
                  type="text"
                  value={ncCausaRaiz}
                  onChange={(e) => setNcCausaRaiz(e.target.value)}
                  placeholder="Causa raíz identificada"
                  className="h-10 rounded-lg border border-stone-300 px-3 text-sm"
                />
                <input
                  type="text"
                  value={ncAccion}
                  onChange={(e) => setNcAccion(e.target.value)}
                  placeholder="Acción correctora / contención inmediata"
                  className="h-10 rounded-lg border border-stone-300 px-3 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="h-11 rounded-xl bg-[#7C2D50] px-6 text-sm font-semibold text-white hover:bg-[#642340]"
              >
                {saving ? 'Guardando…' : 'Abrir No Conformidad'}
              </button>
            </div>
          </form>
        )}

        {/* NC Table */}
        <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-stone-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'Abierta', 'En curso', 'Cerrada'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setNcFilter(st)}
                  className={`h-8 rounded-lg px-3 text-xs font-semibold ${
                    ncFilter === st ? 'bg-[#7C2D50] text-white' : 'bg-stone-100 text-zinc-700 hover:bg-stone-200'
                  }`}
                >
                  {st === 'all' ? 'Todas' : st}
                </button>
              ))}
            </div>
            <div className="relative w-full md:w-64">
              <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-2.5" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar NC…"
                className="w-full h-9 rounded-lg border border-stone-200 pl-9 pr-3 text-xs"
              />
            </div>
          </div>

          <div className="divide-y divide-stone-200">
            {filteredNcs.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-zinc-500">Sin No Conformidades en este filtro.</div>
            ) : (
              filteredNcs.map((nc) => (
                <div key={nc.id} className="p-4 flex flex-col md:flex-row md:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-bold ${
                          nc.gravedad === 'Crítica'
                            ? 'text-rose-700'
                            : nc.gravedad === 'Mayor'
                              ? 'text-amber-700'
                              : 'text-zinc-600'
                        }`}
                      >
                        {String(nc.gravedad || 'Mayor')}
                      </span>
                      <span className="text-zinc-300">·</span>
                      <span className="font-mono text-zinc-500">{nc.fecha}</span>
                      <span className="text-zinc-300">·</span>
                      <span className="text-zinc-600">{String(nc.origen || 'APPCC')}</span>
                      <span className="text-zinc-300">·</span>
                      <span
                        className={`font-semibold ${
                          nc.estado === 'Cerrada' ? 'text-emerald-700' : 'text-[#7C2D50]'
                        }`}
                      >
                        {String(nc.estado || 'Abierta')}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-zinc-900">{String(nc.titulo)}</div>
                    {Boolean(nc.desc) && <p className="text-xs text-zinc-600">{String(nc.desc)}</p>}
                    {Boolean(nc.causaRaiz) && (
                      <div className="text-xs text-zinc-700">
                        <span className="font-semibold">Causa raíz:</span> {String(nc.causaRaiz)}
                      </div>
                    )}
                    {Boolean(nc.capaAccion || nc.accion) && (
                      <div className="text-xs text-zinc-700">
                        <span className="font-semibold">CAPA:</span> {String(nc.capaAccion || nc.accion)}
                      </div>
                    )}
                  </div>
                  {!readOnly && nc.estado !== 'Cerrada' && (
                    <button
                      type="button"
                      onClick={() => openCapaModal(nc)}
                      className="h-9 shrink-0 rounded-lg bg-[#7C2D50] px-3.5 text-xs font-semibold text-white hover:bg-[#642340]"
                    >
                      Cerrar CAPA
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* CAPA Modal */}
        {capaTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
            <form
              onSubmit={handleCloseCapa}
              className="w-full max-w-lg rounded-xl border border-stone-200 bg-white p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h4 className="text-base font-bold text-zinc-900">Cierre CAPA de No Conformidad</h4>
                  <p className="text-xs text-zinc-500">{String(capaTarget.titulo)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setCapaTarget(null)}
                  className="rounded-lg p-1 text-zinc-500 hover:bg-stone-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Acción correctora aplicada *</label>
                <textarea
                  rows={3}
                  required
                  value={capaAccion}
                  onChange={(e) => setCapaAccion(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 p-2.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Responsable</label>
                  <input
                    type="text"
                    value={capaResponsable}
                    onChange={(e) => setCapaResponsable(e.target.value)}
                    className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Fecha verif.</label>
                  <input
                    type="date"
                    value={capaFechaVerif}
                    onChange={(e) => setCapaFechaVerif(e.target.value)}
                    className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">¿Eficaz?</label>
                  <select
                    value={capaEficaz}
                    onChange={(e) => setCapaEficaz(e.target.value as 'Sí' | 'Pendiente seguimiento')}
                    className="w-full h-10 rounded-lg border border-stone-300 bg-white px-2 text-sm"
                  >
                    <option value="Sí">Sí, verificada</option>
                    <option value="Pendiente seguimiento">Pendiente seguimiento</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCapaTarget(null)}
                  className="h-10 rounded-lg border border-stone-300 px-4 text-sm font-medium text-zinc-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="h-10 rounded-lg bg-[#7C2D50] px-5 text-sm font-semibold text-white hover:bg-[#642340]"
                >
                  Cerrar NC
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // --- RENDER: CHECKLIST 12 PUNTOS ---
  if (mode === 'checklist') {
    const noOkCount = Object.values(chkAnswers).filter((v) => v === 'No OK').length;
    const history = db.records.filter((r) => r.type === 'checklist').slice(0, 40);

    const handleChecklistSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (readOnly) return;
      if (noOkCount > 0 && !chkObs.trim()) {
        notify('Has marcado puntos No OK: añade una observación descriptiva.', 'error');
        return;
      }
      setSaving(true);
      try {
        await addRecord(
          'checklist',
          {
            fecha: todayStr(),
            turno: chkTurno,
            tipo: chkTipo,
            responsable: signOperario || session?.operario,
            items: chkAnswers,
            noOkCount,
            resultado: noOkCount === 0 ? 'Conforme' : 'Con incidencias',
            obs: chkObs.trim(),
          },
          { signOffOperario: signOperario, signOffPin: signPin },
        );
        notify('Checklist de turno registrado');
        setChkObs('');
        setSignPin('');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error al guardar checklist', 'error');
      } finally {
        setSaving(false);
      }
    };

    return (
      <div className="space-y-6">
        {!readOnly && (
          <form onSubmit={handleChecklistSubmit} className="rounded-xl border border-stone-200 bg-white p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-bold text-zinc-900">Checklist diario de apertura / cierre (12 puntos)</h3>
                <p className="text-xs text-zinc-500">Verificación visual de buenas prácticas antes o después de la actividad.</p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={chkTurno}
                  onChange={(e) => setChkTurno(e.target.value as 'Mañana' | 'Tarde')}
                  className="h-9 rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-medium"
                >
                  <option value="Mañana">Turno Mañana</option>
                  <option value="Tarde">Turno Tarde</option>
                </select>
                <select
                  value={chkTipo}
                  onChange={(e) => setChkTipo(e.target.value as 'Apertura' | 'Cierre')}
                  className="h-9 rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-medium"
                >
                  <option value="Apertura">Apertura</option>
                  <option value="Cierre">Cierre</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {CHECKLIST_ITEMS.map((item, idx) => {
                const val = chkAnswers[item.k] || 'OK';
                return (
                  <div
                    key={item.k}
                    className="rounded-xl border border-stone-200 bg-stone-50/50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <span className="text-xs sm:text-sm font-medium text-zinc-800">
                      <span className="font-mono text-zinc-400 mr-1.5">{String(idx + 1).padStart(2, '0')}</span>
                      {item.l}
                    </span>
                    <div className="grid grid-cols-3 sm:flex items-center gap-1.5 shrink-0">
                      {(['OK', 'No OK', 'N/A'] as const).map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setChkAnswers((prev) => ({ ...prev, [item.k]: opt }))}
                          className={`touch-press min-h-[44px] sm:min-w-[56px] rounded-xl px-3 text-xs font-semibold border ${
                            val === opt
                              ? opt === 'OK'
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : opt === 'No OK'
                                  ? 'bg-rose-600 border-rose-600 text-white'
                                  : 'bg-zinc-700 border-zinc-700 text-white'
                              : 'bg-white border-stone-200 text-zinc-600 hover:bg-stone-50'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Observaciones {noOkCount > 0 && <span className="text-rose-600">* (obligatorio)</span>}
              </label>
              <input
                type="text"
                value={chkObs}
                onChange={(e) => setChkObs(e.target.value)}
                placeholder="Detalle de incidencias o anotaciones del turno"
                className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
              />
            </div>

            <SignOffBlock operario={signOperario} onOperarioChange={setSignOperario} pin={signPin} onPinChange={setSignPin} />

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="h-11 rounded-xl bg-[#7C2D50] px-6 text-sm font-semibold text-white hover:bg-[#642340]"
              >
                {saving ? 'Guardando…' : 'Guardar checklist firmado'}
              </button>
            </div>
          </form>
        )}

        <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stone-200">
            <h4 className="text-sm font-semibold text-zinc-900">Historial de checklists</h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-50 text-xs font-semibold text-zinc-500 border-b border-stone-200">
                <tr>
                  <th className="px-4 py-2.5">Fecha</th>
                  <th className="px-4 py-2.5">Sede</th>
                  <th className="px-4 py-2.5">Turno / Tipo</th>
                  <th className="px-4 py-2.5">Resultado</th>
                  <th className="px-4 py-2.5">Firmas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {history.map((r) => (
                  <tr key={r.id} className="hover:bg-stone-50/70">
                    <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-zinc-600">{r.fecha}</td>
                    <td className="px-4 py-2.5 text-zinc-700">{r.instalacionName || '—'}</td>
                    <td className="px-4 py-2.5 text-zinc-900 font-medium">
                      {String(r.turno || '')} · {String(r.tipo || '')}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`text-xs font-semibold ${
                          Number(r.noOkCount) > 0 ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {String(r.resultado || 'Conforme')} ({Number(r.noOkCount || 0)} No OK)
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-zinc-600">{r.firmadoPor || r.registradoPor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // --- RENDER: AUDITORIA 5 BLOQUES ---
  if (mode === 'auditoria') {
    const allItems = AUDITORIA_BLOCKS.flatMap((b) => b.items);
    const noOk = allItems.filter((i) => audAnswers[i.k] === 'No OK').length;
    const history = db.records.filter((r) => r.type === 'auditoria').slice(0, 30);

    const handleAuditSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (readOnly) return;
      setSaving(true);
      try {
        await addRecord('auditoria', {
          fecha: todayStr(),
          alcance: audAlcance.trim(),
          noOkCount: noOk,
          resultado: noOk === 0 ? 'Conforme' : `${noOk} hallazgo(s)`,
          items: audAnswers,
          obs: audObs.trim(),
        });
        notify('Auditoría interna APPCC registrada');
        setAudObs('');
      } finally {
        setSaving(false);
      }
    };

    return (
      <div className="space-y-6">
        {!readOnly && (
          <form onSubmit={handleAuditSubmit} className="rounded-xl border border-stone-200 bg-white p-5 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-bold text-zinc-900">Auditoría interna de autocontrol APPCC</h3>
                <p className="text-xs text-zinc-500">5 bloques · 15 puntos de verificación periódica de planta.</p>
              </div>
              <ClipboardCheck className="h-5 w-5 text-[#7C2D50]" />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">Alcance / Instalación auditada</label>
              <input
                type="text"
                value={audAlcance}
                onChange={(e) => setAudAlcance(e.target.value)}
                className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
              />
            </div>

            <div className="space-y-4">
              {AUDITORIA_BLOCKS.map((blk) => (
                <div key={blk.title} className="rounded-xl border border-stone-200 overflow-hidden">
                  <div className="bg-stone-50 px-4 py-2 text-xs font-bold text-zinc-700 border-b border-stone-200">
                    {blk.title}
                  </div>
                  <div className="divide-y divide-stone-200">
                    {blk.items.map((it) => {
                      const val = audAnswers[it.k] || 'OK';
                      return (
                        <div key={it.k} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <span className="text-xs sm:text-sm text-zinc-800">{it.l}</span>
                          <div className="grid grid-cols-3 sm:flex items-center gap-1.5 shrink-0">
                            {(['OK', 'No OK', 'N/A'] as const).map((opt) => (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => setAudAnswers((prev) => ({ ...prev, [it.k]: opt }))}
                                className={`touch-press min-h-[44px] sm:min-w-[54px] rounded-xl px-2.5 text-xs font-semibold border ${
                                  val === opt
                                    ? opt === 'OK'
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : opt === 'No OK'
                                        ? 'bg-rose-600 border-rose-600 text-white'
                                        : 'bg-zinc-700 border-zinc-700 text-white'
                                    : 'bg-white border-stone-200 text-zinc-600 hover:bg-stone-50'
                                }`}
                              >
                                {opt}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">Conclusiones y hallazgos</label>
              <textarea
                rows={2}
                value={audObs}
                onChange={(e) => setAudObs(e.target.value)}
                placeholder="Resumen de desviaciones o mejoras detectadas"
                className="w-full rounded-lg border border-stone-300 p-2.5 text-sm"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="h-11 rounded-xl bg-[#7C2D50] px-6 text-sm font-semibold text-white hover:bg-[#642340]"
              >
                Guardar auditoría ({noOk} hallazgos)
              </button>
            </div>
          </form>
        )}

        <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stone-200">
            <h4 className="text-sm font-semibold text-zinc-900">Auditorías registradas</h4>
          </div>
          <div className="divide-y divide-stone-200">
            {history.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-zinc-500">Sin auditorías registradas todavía.</div>
            ) : (
              history.map((r) => (
                <div key={r.id} className="px-5 py-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-mono text-zinc-500">
                      {r.fecha} · {r.registradoPor}
                    </div>
                    <div className="text-sm font-semibold text-zinc-900">{String(r.alcance || 'Auditoría APPCC')}</div>
                    {Boolean(r.obs) && <div className="text-xs text-zinc-600">{String(r.obs)}</div>}
                  </div>
                  <span
                    className={`text-xs font-bold ${
                      Number(r.noOkCount) > 0 ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {String(r.resultado || 'Conforme')}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- RENDER: INFORMES SANIDAD ---
  if (mode === 'informes') {
    const previewRows = db.records
      .filter((r) => (repType === 'all' ? true : r.type === repType))
      .filter((r) => (!repFrom || r.fecha >= repFrom) && (!repTo || r.fecha <= repTo))
      .slice(0, 120);

    const handleExport = () => {
      const count = exportRecordsCsv(db.records, repType, repFrom, repTo);
      notify(`Exportados ${count} registros a CSV`);
    };

    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-stone-200 bg-white p-5 space-y-4 no-print">
          <div className="flex items-center justify-between pb-3 border-b border-stone-200">
            <div>
              <h3 className="text-base font-bold text-zinc-900">Informes oficiales para inspección de Sanidad</h3>
              <p className="text-xs text-zinc-500">
                Filtra por tipo de registro y rango de fechas para exportar en CSV (Excel) o imprimir el dossier APPCC.
              </p>
            </div>
            <FileSpreadsheet className="h-5 w-5 text-[#7C2D50]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Tipo de registro</label>
              <select
                value={repType}
                onChange={(e) => setRepType(e.target.value as RecordType | 'all')}
                className="w-full h-10 rounded-lg border border-stone-300 bg-white px-3 text-sm"
              >
                <option value="all">Todos los registros APPCC</option>
                {Object.entries(TYPE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Desde</label>
              <input
                type="date"
                value={repFrom}
                onChange={(e) => setRepFrom(e.target.value)}
                className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Hasta</label>
              <input
                type="date"
                value={repTo}
                onChange={(e) => setRepTo(e.target.value)}
                className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-4 flex gap-2">
              <button
                type="button"
                onClick={handleExport}
                className="flex-1 h-10 inline-flex items-center justify-center gap-2 rounded-lg bg-[#7C2D50] px-4 text-xs font-semibold text-white hover:bg-[#642340]"
              >
                <Download className="h-4 w-4" /> Exportar CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-10 inline-flex items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white px-4 text-xs font-semibold text-zinc-800 hover:bg-stone-50"
              >
                <Printer className="h-4 w-4" /> Imprimir
              </button>
            </div>
          </div>
        </div>

        {/* Printable dossier table */}
        <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
            <div>
              <h4 className="text-sm font-bold text-zinc-900">
                Dossier APPCC — Pastelería La Oriental Sin Gluten ({repFrom} a {repTo})
              </h4>
              <p className="text-xs text-zinc-500">{previewRows.length} registros incluidos en la vista</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-stone-50 font-semibold text-zinc-500 border-b border-stone-200">
                <tr>
                  <th className="px-3 py-2">Fecha</th>
                  <th className="px-3 py-2">Registro</th>
                  <th className="px-3 py-2">Sede</th>
                  <th className="px-3 py-2">Detalle</th>
                  <th className="px-3 py-2">Valor / Dictamen</th>
                  <th className="px-3 py-2">1ª / 2ª Firma</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {previewRows.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-mono tabular-nums text-zinc-600">{r.fecha}</td>
                    <td className="px-3 py-2 font-medium text-zinc-800">{TYPE_LABELS[r.type] || r.type}</td>
                    <td className="px-3 py-2 text-zinc-600">{r.instalacionName || '—'}</td>
                    <td className="px-3 py-2 text-zinc-900">
                      {String(r.punto || r.zona || r.producto || r.materia || r.titulo || r.proveedor || '—')}
                    </td>
                    <td className="px-3 py-2 text-zinc-700">
                      {r.valor != null ? `${r.valor} °C · ` : ''}
                      {String(r.conforme || r.resultado || r.ok || r.estado || r.hallazgo || '—')}
                    </td>
                    <td className="px-3 py-2 text-zinc-600">
                      {r.firmadoPor || r.registradoPor}
                      {(r.firmaCalidadPor || r.verifiedBy) && ` / Cal: ${r.firmaCalidadPor || r.verifiedBy}`}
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

  // --- REMAINING PREREQUISITE MODES: GLUTEN, PROVEEDORES, AGUA, PLAGAS, FORMACION ---
  const renderHistoryList = (type: RecordType) => {
    const rows = db.records.filter((r) => r.type === type).slice(0, 50);
    return (
      <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
          <h4 className="text-sm font-semibold text-zinc-900">Registros guardados ({rows.length})</h4>
          {canVerify && (
            <span className="inline-flex items-center gap-1 text-xs text-zinc-500">
              <ShieldCheck className="h-3.5 w-3.5 text-[#7C2D50]" /> Firma Calidad
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-stone-50 text-xs font-semibold text-zinc-500 border-b border-stone-200">
              <tr>
                <th className="px-4 py-2.5">Fecha</th>
                <th className="px-4 py-2.5">Detalle principal</th>
                <th className="px-4 py-2.5">Resultado / Estado</th>
                <th className="px-4 py-2.5">Firmas</th>
                {canVerify && <th className="px-4 py-2.5 text-right">Calidad</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-zinc-500">
                    Sin registros todavía.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="hover:bg-stone-50/70">
                    <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-zinc-600">{r.fecha}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-zinc-900">
                        {String(r.proveedor || r.zona || r.punto || r.curso || r.empresa || r.tipo || '—')}
                      </div>
                      <div className="text-xs text-zinc-500">
                        {String(r.producto || r.materia || r.asistentes || r.obs || '')}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-xs font-semibold">
                      <span
                        className={
                          r.resultado === 'No conforme' || r.estado === 'Suspendido' || r.hallazgo === 'Actividad detectada'
                            ? 'text-rose-700'
                            : 'text-emerald-700'
                        }
                      >
                        {String(r.resultado || r.estado || r.hallazgo || (r.horas ? `${r.horas} h` : 'Registrado'))}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-zinc-600">
                      <div>Op: {r.firmadoPor || r.registradoPor}</div>
                      {(r.verified || r.firmaCalidadOk) && (
                        <div className="text-emerald-700 font-medium">
                          Cal: {r.firmaCalidadPor || r.verifiedBy}
                        </div>
                      )}
                    </td>
                    {canVerify && (
                      <td className="px-4 py-2.5 text-right">
                        {!(r.verified || r.firmaCalidadOk) && (
                          <button
                            type="button"
                            onClick={() => setVerifyTarget(r)}
                            className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#7C2D50] hover:bg-[#FDF2F6]"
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
        <VerifyQualityModal record={verifyTarget} onClose={() => setVerifyTarget(null)} />
      </div>
    );
  };

  if (mode === 'gluten') {
    return (
      <div className="space-y-6">
        {!readOnly && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                await addRecord(
                  'gluten',
                  {
                    fecha: todayStr(),
                    zona: gluZona,
                    tipo: gluTipo,
                    resultado: gluResultado,
                    producto: gluProd.trim(),
                    obs: gluObs.trim(),
                  },
                  { signOffOperario: signOperario, signOffPin: signPin },
                );
                notify('Control sin gluten registrado');
                setGluObs('');
                setSignPin('');
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Error', 'error');
              } finally {
                setSaving(false);
              }
            }}
            className="rounded-xl border border-stone-200 bg-white p-5 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-bold text-zinc-900">Control específico sin gluten (&lt; 20 ppm)</h3>
                <p className="text-xs text-zinc-500">Test ELISA rápido, separación de utensilios y verificación de línea.</p>
              </div>
              <WheatOff className="h-5 w-5 text-[#7C2D50]" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Zona / Línea</label>
                <input
                  type="text"
                  value={gluZona}
                  onChange={(e) => setGluZona(e.target.value)}
                  className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Tipo de control</label>
                <select
                  value={gluTipo}
                  onChange={(e) => setGluTipo(e.target.value)}
                  className="w-full h-10 rounded-lg border border-stone-300 bg-white px-3 text-sm"
                >
                  <option value="Análisis / test">Test ELISA rápido (&lt; 5 ppm)</option>
                  <option value="Separación utensilios">Separación utensilios / bandejas</option>
                  <option value="Limpieza cambio lote">Verificación limpieza previa</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Producto evaluado</label>
                <input
                  type="text"
                  value={gluProd}
                  onChange={(e) => setGluProd(e.target.value)}
                  placeholder="Ej. Hogaza artesanal SG"
                  className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Resultado</label>
                <select
                  value={gluResultado}
                  onChange={(e) => setGluResultado(e.target.value as 'Conforme' | 'No conforme')}
                  className="w-full h-10 rounded-lg border border-stone-300 bg-white px-3 text-sm"
                >
                  <option value="Conforme">Conforme (Negativo)</option>
                  <option value="No conforme">No conforme (Positivo / Riesgo)</option>
                </select>
              </div>
            </div>
            <input
              type="text"
              value={gluObs}
              onChange={(e) => setGluObs(e.target.value)}
              placeholder="Resultado ppm, kit utilizado o medida aplicada"
              className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
            />
            <SignOffBlock operario={signOperario} onOperarioChange={setSignOperario} pin={signPin} onPinChange={setSignPin} />
            <div className="flex justify-end">
              <button type="submit" disabled={saving} className="h-11 rounded-xl bg-[#7C2D50] px-6 text-sm font-semibold text-white">
                Guardar control sin gluten
              </button>
            </div>
          </form>
        )}
        {renderHistoryList('gluten')}
      </div>
    );
  }

  if (mode === 'proveedores') {
    return (
      <div className="space-y-6">
        {!readOnly && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!provNombre.trim()) return;
              await addRecord('proveedores', {
                fecha: todayStr(),
                proveedor: provNombre.trim(),
                nombre: provNombre.trim(),
                materia: provMateria.trim(),
                certificado: provCert.trim(),
                caducidad: provCad || null,
                estado: provEstado,
                obs: provObs.trim(),
              });
              notify(`Proveedor guardado: ${provNombre.trim()}`);
              setProvNombre('');
              setProvMateria('');
              setProvObs('');
            }}
            className="rounded-xl border border-stone-200 bg-white p-5 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-bold text-zinc-900">Homologación y vigilancia de proveedores</h3>
                <p className="text-xs text-zinc-500">Control documental sin gluten, RGSEAA y vigencia de certificados.</p>
              </div>
              <Award className="h-5 w-5 text-[#7C2D50]" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Proveedor *</label>
                <input
                  type="text"
                  required
                  value={provNombre}
                  onChange={(e) => setProvNombre(e.target.value)}
                  className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Materias suministradas</label>
                <input
                  type="text"
                  value={provMateria}
                  onChange={(e) => setProvMateria(e.target.value)}
                  className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Certificado</label>
                <input
                  type="text"
                  value={provCert}
                  onChange={(e) => setProvCert(e.target.value)}
                  className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Vigencia cert.</label>
                <input
                  type="date"
                  value={provCad}
                  onChange={(e) => setProvCad(e.target.value)}
                  className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Estado</label>
                <select
                  value={provEstado}
                  onChange={(e) => setProvEstado(e.target.value as 'Homologado' | 'En revisión' | 'Suspendido')}
                  className="w-full h-10 rounded-lg border border-stone-300 bg-white px-2 text-sm"
                >
                  <option value="Homologado">Homologado</option>
                  <option value="En revisión">En revisión</option>
                  <option value="Suspendido">Suspendido</option>
                </select>
              </div>
            </div>
            <div className="flex gap-3">
              <input
                type="text"
                value={provObs}
                onChange={(e) => setProvObs(e.target.value)}
                placeholder="Observaciones o número RGSEAA"
                className="flex-1 h-10 rounded-lg border border-stone-300 px-3 text-sm"
              />
              <button type="submit" className="h-10 rounded-lg bg-[#7C2D50] px-5 text-sm font-semibold text-white">
                Guardar proveedor
              </button>
            </div>
          </form>
        )}
        {renderHistoryList('proveedores')}
      </div>
    );
  }

  if (mode === 'agua') {
    return (
      <div className="space-y-6">
        {!readOnly && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await addRecord('agua', {
                fecha: todayStr(),
                punto: aguaPunto,
                cloro: Number(aguaCloro),
                ph: Number(aguaPh),
                resultado: aguaRes,
                obs: aguaObs.trim(),
              });
              notify('Control de potabilidad del agua guardado');
              setAguaObs('');
            }}
            className="rounded-xl border border-stone-200 bg-white p-5 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-bold text-zinc-900">Control de potabilidad del agua</h3>
                <p className="text-xs text-zinc-500">Cloro residual libre (0.2–1.0 mg/l), pH (6.5–8.5) y caracteres organolépticos.</p>
              </div>
              <Droplets className="h-5 w-5 text-[#7C2D50]" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="text"
                value={aguaPunto}
                onChange={(e) => setAguaPunto(e.target.value)}
                placeholder="Punto de muestreo"
                className="h-10 rounded-lg border border-stone-300 px-3 text-sm"
              />
              <input
                type="number"
                step="0.05"
                value={aguaCloro}
                onChange={(e) => setAguaCloro(e.target.value)}
                placeholder="Cloro mg/l"
                className="h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono"
              />
              <input
                type="number"
                step="0.1"
                value={aguaPh}
                onChange={(e) => setAguaPh(e.target.value)}
                placeholder="pH"
                className="h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono"
              />
              <select
                value={aguaRes}
                onChange={(e) => setAguaRes(e.target.value as 'Conforme' | 'No conforme')}
                className="h-10 rounded-lg border border-stone-300 bg-white px-3 text-sm"
              >
                <option value="Conforme">Conforme</option>
                <option value="No conforme">No conforme</option>
              </select>
            </div>
            <div className="flex gap-3">
              <input
                type="text"
                value={aguaObs}
                onChange={(e) => setAguaObs(e.target.value)}
                placeholder="Observaciones (olor, sabor, turbidez)"
                className="flex-1 h-10 rounded-lg border border-stone-300 px-3 text-sm"
              />
              <button type="submit" className="h-10 rounded-lg bg-[#7C2D50] px-5 text-sm font-semibold text-white">
                Registrar muestreo
              </button>
            </div>
          </form>
        )}
        {renderHistoryList('agua')}
      </div>
    );
  }

  if (mode === 'plagas') {
    return (
      <div className="space-y-6">
        {!readOnly && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await addRecord('plagas', {
                fecha: todayStr(),
                empresa: plagaEmpresa.trim(),
                tipo: plagaTipo,
                hallazgo: plagaHallazgo,
                obs: plagaObs.trim(),
              });
              notify('Revisión DDD / control de plagas registrada');
              setPlagaObs('');
            }}
            className="rounded-xl border border-stone-200 bg-white p-5 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-bold text-zinc-900">Plan de vigilancia y control de plagas (DDD)</h3>
                <p className="text-xs text-zinc-500">Revisiones de portacebos, insectocaptores y certificaciones externas.</p>
              </div>
              <Bug className="h-5 w-5 text-[#7C2D50]" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={plagaEmpresa}
                onChange={(e) => setPlagaEmpresa(e.target.value)}
                placeholder="Empresa DDD / Inspector interno"
                className="h-10 rounded-lg border border-stone-300 px-3 text-sm"
              />
              <input
                type="text"
                value={plagaTipo}
                onChange={(e) => setPlagaTipo(e.target.value)}
                placeholder="Actuación realizada"
                className="h-10 rounded-lg border border-stone-300 px-3 text-sm"
              />
              <select
                value={plagaHallazgo}
                onChange={(e) =>
                  setPlagaHallazgo(e.target.value as 'Sin incidencias' | 'Incidencia menor' | 'Actividad detectada')
                }
                className="h-10 rounded-lg border border-stone-300 bg-white px-3 text-sm"
              >
                <option value="Sin incidencias">Sin incidencias</option>
                <option value="Incidencia menor">Incidencia menor (burlete/puerta)</option>
                <option value="Actividad detectada">Actividad detectada</option>
              </select>
            </div>
            <div className="flex gap-3">
              <input
                type="text"
                value={plagaObs}
                onChange={(e) => setPlagaObs(e.target.value)}
                placeholder="Nº certificado o ubicación revisada"
                className="flex-1 h-10 rounded-lg border border-stone-300 px-3 text-sm"
              />
              <button type="submit" className="h-10 rounded-lg bg-[#7C2D50] px-5 text-sm font-semibold text-white">
                Guardar registro DDD
              </button>
            </div>
          </form>
        )}
        {renderHistoryList('plagas')}
      </div>
    );
  }

  // --- FORMACION ---
  return (
    <div className="space-y-6">
      {!readOnly && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await addRecord('formacion', {
              fecha: todayStr(),
              curso: formCurso.trim(),
              asistentes: formAsistentes.trim(),
              impartidoPor: formImp.trim(),
              horas: Number(formHoras) || 1,
              obs: formObs.trim(),
            });
            notify('Registro de formación guardado');
            setFormAsistentes('');
            setFormObs('');
          }}
          className="rounded-xl border border-stone-200 bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-stone-200">
            <div>
              <h3 className="text-base font-bold text-zinc-900">Plan de formación higiénico-sanitaria</h3>
              <p className="text-xs text-zinc-500">Registro de sesiones de manipulación, alérgenos y protocolo sin gluten.</p>
            </div>
            <GraduationCap className="h-5 w-5 text-[#7C2D50]" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-5">
              <input
                type="text"
                required
                value={formCurso}
                onChange={(e) => setFormCurso(e.target.value)}
                placeholder="Título de la formación"
                className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
              />
            </div>
            <div className="sm:col-span-4">
              <input
                type="text"
                required
                value={formAsistentes}
                onChange={(e) => setFormAsistentes(e.target.value)}
                placeholder="Asistentes (ej. Carlos Méndez, Marta Gómez)"
                className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <input
                type="text"
                value={formImp}
                onChange={(e) => setFormImp(e.target.value)}
                placeholder="Formador"
                className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
              />
            </div>
            <div className="sm:col-span-1">
              <input
                type="number"
                min="0.5"
                step="0.5"
                value={formHoras}
                onChange={(e) => setFormHoras(e.target.value)}
                title="Duración (h)"
                className="w-full h-10 rounded-lg border border-stone-300 px-2 text-sm font-mono"
              />
            </div>
          </div>
          <div className="flex gap-3">
            <input
              type="text"
              value={formObs}
              onChange={(e) => setFormObs(e.target.value)}
              placeholder="Notas o evaluación práctica"
              className="flex-1 h-10 rounded-lg border border-stone-300 px-3 text-sm"
            />
            <button type="submit" className="h-10 rounded-lg bg-[#7C2D50] px-5 text-sm font-semibold text-white">
              Registrar sesión
            </button>
          </div>
        </form>
      )}
      {renderHistoryList('formacion')}
    </div>
  );
};
