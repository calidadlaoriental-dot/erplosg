import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BellRing,
  BookOpen,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudOff,
  Copy,
  Database,
  Download,
  Edit3,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Send,
  ServerCog,
  Settings2,
  ShieldCheck,
  Sliders,
  Sparkles,
  Thermometer,
  Trash2,
  Upload,
  Users,
  Webhook,
  Wrench,
  X,
} from 'lucide-react';
import { useAppcc } from '../../context/AppccContext';
import { ALLERGEN_CATALOG, DEPT_SEEDS, TYPE_LABELS } from '../../data/seed';
import {
  buildRecipesCsvTemplate,
  computeEquipmentCalibrations,
  defaultLimitsForEquipoTipo,
  evaluateTemp,
  fmtDateTime,
  makeSiglas,
  parseRecipesCsv,
  RolePolicy,
  todayStr,
} from '../../services/domain';
import {
  inviteTerminalEmailInFirestore,
  listInvitesInFirestore,
  ObradorInvite,
  revokeInviteInFirestore,
} from '../../services/firestoreSync';
import { downloadTextFile, sanitizeDatabaseForBackupExport } from '../../services/storage';
import {
  AlertConfig,
  AppccDatabaseState,
  AppccRecord,
  CalibrationFrequency,
  CleaningFrequency,
  EquipoFrio,
  ErpConfig,
  IngredienteReceta,
  LimitsConfig,
  Receta,
  RoleId,
} from '../../types/appcc';

type AdminMode =
  | 'modificaciones'
  | 'equipos'
  | 'instalaciones'
  | 'recetas'
  | 'trabajadores'
  | 'limites_config'
  | 'alertas_config'
  | 'erp_config'
  | 'audit_log'
  | 'backup_local'
  | 'chat';

export const AdminModule: React.FC<{ mode: AdminMode }> = ({ mode }) => {
  const {
    db,
    session,
    notify,
    addRecord,
    amendRecord,
    saveInstalacion,
    deleteInstalacion,
    saveEquipo,
    deleteEquipo,
    saveZonasForInstalacion,
    saveZonasSchedule,
    saveWorker,
    toggleWorkerActive,
    saveReceta,
    deleteReceta,
    mergeOdooRecipes,
    importRecipesCsv,
    saveLimits,
    saveAlertConfig,
    saveErpConfig,
    restoreBackup,
    clearOperationalRecords,
    cloudStatus,
    signInCloud,
    signOutCloud,
    flushCloudOutbox,
    getFirebaseIdToken,
    pinVault,
    unlockPinVaultWithPin,
  } = useAppcc();

  const canManage = RolePolicy.canManageCatalog(session);
  const canAmend = RolePolicy.canAmendRecords(session);
  const canViewPins = RolePolicy.canViewPins(session);

  // --- MODIFICACIONES state ---
  const [modTab, setModTab] = useState<'equipos' | 'zonas' | 'registros'>('equipos');
  const [modInstId, setModInstId] = useState<string>(
    session?.instalacionId || db.instalaciones[0]?.id || 'inst_ventilla',
  );
  const [editingEqId, setEditingEqId] = useState<string | null>(null);
  const [newEqName, setNewEqName] = useState('');
  const [newEqTipo, setNewEqTipo] = useState('Frío positivo');
  const [eqTempMin, setEqTempMin] = useState<string>('0');
  const [eqTempMax, setEqTempMax] = useState<string>('8');
  const [eqCalFreq, setEqCalFreq] = useState<CalibrationFrequency>('mensual');
  const [eqPatron, setEqPatron] = useState<string>('Sonda cámara / agua-hielo 0 °C');
  const [eqNotas, setEqNotas] = useState<string>('');
  const [eqActive, setEqActive] = useState<boolean>(true);
  const [showGlobalLimits, setShowGlobalLimits] = useState<boolean>(false);

  const [newZonaInput, setNewZonaInput] = useState('');
  const [newZonaFreq, setNewZonaFreq] = useState<CleaningFrequency>('diaria');
  const [editingZonaIdx, setEditingZonaIdx] = useState<number | null>(null);
  const [editingZonaText, setEditingZonaText] = useState('');

  const [regAllInsts, setRegAllInsts] = useState<boolean>(false);
  const [regTypeFilter, setRegTypeFilter] = useState<string>('all');
  const [regSearch, setRegSearch] = useState<string>('');

  const [amendTarget, setAmendTarget] = useState<AppccRecord | null>(null);
  const [amendInstId, setAmendInstId] = useState<string>('inst_ventilla');
  const [amendFecha, setAmendFecha] = useState<string>('');
  const [amendFieldVal, setAmendFieldVal] = useState('');
  const [amendStatusVal, setAmendStatusVal] = useState('');
  const [amendMotivo, setAmendMotivo] = useState('');

  // --- EQUIPOS & CALIBRACION state ---
  const [calEquipo, setCalEquipo] = useState('Báscula obrador 1');
  const [calPatron, setCalPatron] = useState('Pesa patrón 1000 g');
  const [calDesvio, setCalDesvio] = useState('0.0');
  const [calRes, setCalRes] = useState<'Conforme' | 'Ajustado' | 'Fuera servicio'>('Conforme');
  const [calObs, setCalObs] = useState('');

  // --- INSTALACIONES state ---
  const [instName, setInstName] = useState('');
  const [instCode, setInstCode] = useState('');
  const [instTipo, setInstTipo] = useState<'obrador' | 'tienda' | 'almacen'>('tienda');
  const [instDir, setInstDir] = useState('');

  // --- RECETAS state ---
  const [editingRecId, setEditingRecId] = useState<string | null>(null);
  const [recProd, setRecProd] = useState('');
  const [recSiglas, setRecSiglas] = useState('');
  const [recPesoG, setRecPesoG] = useState('500');
  const [recNotas, setRecNotas] = useState('');
  const [recAlergenos, setRecAlergenos] = useState<string[]>([]);
  const [recIngs, setRecIngs] = useState<IngredienteReceta[]>([
    { nombre: 'Harina de arroz', cantidadTeorica: 5 },
  ]);

  // --- TRABAJADORES state ---
  const [wEditId, setWEditId] = useState<string | null>(null);
  const [wNombre, setWNombre] = useState('');
  const [wDeptos, setWDeptos] = useState<RoleId[]>(['produccion']);
  const [wInst, setWInst] = useState<string>('inst_ventilla');
  const [wPin, setWPin] = useState('');
  const [revealedWorkerId, setRevealedWorkerId] = useState<string | null>(null);
  const [vaultUnlockPin, setVaultUnlockPin] = useState('');
  const [vaultUnlockBusy, setVaultUnlockBusy] = useState(false);

  // --- CONFIRM DELETE modal ---
  const [confirmDelete, setConfirmDelete] = useState<{
    kind: 'equipo' | 'receta' | 'instalacion';
    id: string;
    label: string;
  } | null>(null);

  // --- LIMITES state ---
  const [limDraft, setLimDraft] = useState<LimitsConfig>(() => db.limits);

  // --- ALERTAS CONFIG state ---
  const [alertDraft, setAlertDraft] = useState<AlertConfig>(() => db.alertConfig);

  // --- ERP CONFIG & CLOUD state ---
  const [erpDraft, setErpDraft] = useState<ErpConfig>(() => db.erpConfig);
  const [erpStatus, setErpStatus] = useState<string>('');
  const [testingErp, setTestingErp] = useState(false);
  const [syncingBom, setSyncingBom] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [invites, setInvites] = useState<ObradorInvite[]>([]);
  const [invitesLoading, setInvitesLoading] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<ObradorInvite['role']>('produccion');
  const [apiStatus, setApiStatus] = useState<{
    keyConfigured: boolean;
    keySource: string;
    keyPrefix: string | null;
    mirrorUpdatedAt: string | null;
    mirrorRecordsCount: number;
    pendingInboxCount: number;
    endpoints: string[];
  } | null>(null);
  const [claimedApiKey, setClaimedApiKey] = useState('');
  const [testApiKeyInput, setTestApiKeyInput] = useState('');
  const [apiTestResult, setApiTestResult] = useState('');
  const [claimingKey, setClaimingKey] = useState(false);
  const [copiedTag, setCopiedTag] = useState('');
  const [webhookStatus, setWebhookStatus] = useState('');
  const [testingWebhook, setTestingWebhook] = useState(false);

  const loadErpAndCloudMeta = useCallback(async () => {
    try {
      const token = await getFirebaseIdToken();
      if (token) {
        const res = await fetch('/api/erp/v1/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          setApiStatus(data);
        } else {
          setApiStatus(null);
        }
      } else {
        setApiStatus(null);
      }
    } catch {
      // ignore offline status fetch
    }
    if (cloudStatus.authorized) {
      setInvitesLoading(true);
      try {
        const list = await listInvitesInFirestore();
        setInvites(list);
      } catch {
        setInvites([]);
      } finally {
        setInvitesLoading(false);
      }
    } else {
      setInvites([]);
    }
  }, [cloudStatus.authorized, getFirebaseIdToken]);

  useEffect(() => {
    setErpDraft(db.erpConfig);
  }, [db.erpConfig]);

  useEffect(() => {
    setLimDraft(db.limits);
  }, [db.limits]);

  useEffect(() => {
    if (mode === 'erp_config') {
      void loadErpAndCloudMeta();
    }
  }, [mode, loadErpAndCloudMeta]);

  useEffect(() => {
    if (!canViewPins) {
      setRevealedWorkerId(null);
      setVaultUnlockPin('');
      setWPin('');
    }
  }, [canViewPins]);

  useEffect(() => {
    if (!revealedWorkerId) return;
    const t = setTimeout(() => setRevealedWorkerId(null), 15000);
    return () => clearTimeout(t);
  }, [revealedWorkerId]);

  // --- BACKUP reset modal ---
  const [confirmClearModal, setConfirmClearModal] = useState(false);

  // --- CHAT AVISOS state ---
  const [chatMsg, setChatMsg] = useState('');

  const amendableRecords = useMemo(() => {
    const q = regSearch.trim().toLowerCase();
    return db.records
      .filter((r) => !['audit_log', 'stock_mov', 'chat'].includes(r.type))
      .filter((r) => (regAllInsts ? true : (r.instalacionId || 'inst_ventilla') === modInstId))
      .filter((r) => (regTypeFilter === 'all' ? true : r.type === regTypeFilter))
      .filter((r) => {
        if (!q) return true;
        return `${r.punto || ''} ${r.zona || ''} ${r.producto || ''} ${r.materia || ''} ${r.titulo || ''} ${r.lote || ''} ${r.registradoPor || ''} ${r.fecha}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 80);
  }, [db.records, modInstId, regAllInsts, regSearch, regTypeFilter]);

  const confirmDeleteModal = confirmDelete ? (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-5 space-y-4"
      >
        <h4 className="text-base font-bold text-zinc-900">Confirmar eliminación</h4>
        <p className="text-sm text-zinc-600">
          ¿Seguro que deseas eliminar <span className="font-semibold text-zinc-900">«{confirmDelete.label}»</span>? Esta acción se sincronizará con todos los dispositivos.
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setConfirmDelete(null)}
            className="touch-press h-10 rounded-xl border border-stone-300 px-4 text-sm font-medium text-zinc-700 hover:bg-stone-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => {
              if (confirmDelete.kind === 'equipo') {
                if (editingEqId === confirmDelete.id) setEditingEqId(null);
                deleteEquipo(confirmDelete.id);
              } else if (confirmDelete.kind === 'receta') {
                if (editingRecId === confirmDelete.id) setEditingRecId(null);
                deleteReceta(confirmDelete.id);
              } else {
                deleteInstalacion(confirmDelete.id);
              }
              setConfirmDelete(null);
            }}
            className="touch-press h-10 rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700"
          >
            Eliminar
          </button>
        </div>
      </div>
    </div>
  ) : null;

  // ==============================================================
  // 1. MODIFICACIONES (Unificado por sede: Equipos+Límites, Zonas, Registros)
  // ==============================================================
  if (mode === 'modificaciones') {
    const activeInsts = db.instalaciones.filter((i) => i.active);
    const selectedInst =
      db.instalaciones.find((i) => i.id === modInstId) || activeInsts[0] || db.instalaciones[0];
    const instEquipos = db.equipos.filter((e) => e.instalacionId === modInstId);
    const currentZonas = db.zonasByInst[modInstId] || [];

    const suggestedZonesPool =
      selectedInst?.tipo === 'tienda'
        ? [
            'Tienda',
            'Vitrina',
            'Mostrador',
            'Cámara tienda',
            'Almacén tienda',
            'Cafetería / barra',
            'Suelos',
            'Baños',
          ]
        : [
            'Obrador',
            'Cámaras',
            'Utensilios',
            'Suelos',
            'Baños',
            'Mesas de trabajo',
            'Amasadora y batidora',
            'Hornos y bandejas',
            'Zona de envasado',
            'Zona expedición',
            'Almacén seco',
            'Muelle descarga',
            'Vestuario',
          ];

    const availableZoneSuggestions = suggestedZonesPool.filter(
      (z) => !currentZonas.some((cz) => cz.toLowerCase() === z.toLowerCase()),
    );

    const resetEqForm = () => {
      const defs = defaultLimitsForEquipoTipo('Frío positivo');
      setEditingEqId(null);
      setNewEqName('');
      setNewEqTipo('Frío positivo');
      setEqTempMin(String(defs.min));
      setEqTempMax(String(defs.max));
      setEqCalFreq('mensual');
      setEqPatron(defs.patron);
      setEqNotas('');
      setEqActive(true);
    };

    const startEditEquipo = (eq: EquipoFrio) => {
      const defs = defaultLimitsForEquipoTipo(eq.tipo);
      setEditingEqId(eq.id);
      setNewEqName(eq.name);
      setNewEqTipo(eq.tipo);
      setEqTempMin(String(eq.tempMin ?? defs.min));
      setEqTempMax(String(eq.tempMax ?? defs.max));
      setEqCalFreq(eq.frecuenciaCalibracion || 'mensual');
      setEqPatron(eq.patronCalibracion || defs.patron);
      setEqNotas(eq.notas || '');
      setEqActive(eq.active !== false);
    };

    const currentZonasSchedule = db.zonasScheduleByInst?.[modInstId] || {};

    const updateZoneFrequency = (zonaName: string, freq: CleaningFrequency) => {
      saveZonasSchedule(modInstId, {
        ...currentZonasSchedule,
        [zonaName]: freq,
      });
    };

    const addZona = (raw: string, freq: CleaningFrequency = newZonaFreq) => {
      const clean = raw.trim();
      if (!clean) return;
      if (currentZonas.some((z) => z.toLowerCase() === clean.toLowerCase())) {
        notify(`La zona «${clean}» ya existe en esta sede`, 'warn');
        return;
      }
      saveZonasForInstalacion(modInstId, [...currentZonas, clean]);
      saveZonasSchedule(modInstId, {
        ...currentZonasSchedule,
        [clean]: freq,
      });
      setNewZonaInput('');
    };

    const removeZona = (idx: number) => {
      const removedName = currentZonas[idx];
      const next = currentZonas.filter((_, i) => i !== idx);
      saveZonasForInstalacion(modInstId, next);
      if (removedName && currentZonasSchedule[removedName]) {
        const nextSch = { ...currentZonasSchedule };
        delete nextSch[removedName];
        saveZonasSchedule(modInstId, nextSch);
      }
      if (editingZonaIdx === idx) {
        setEditingZonaIdx(null);
        setEditingZonaText('');
      }
    };

    const moveZona = (idx: number, dir: -1 | 1) => {
      const target = idx + dir;
      if (target < 0 || target >= currentZonas.length) return;
      const next = [...currentZonas];
      const tmp = next[idx];
      next[idx] = next[target];
      next[target] = tmp;
      saveZonasForInstalacion(modInstId, next);
    };

    const saveRenamedZona = (idx: number) => {
      const clean = editingZonaText.trim();
      if (!clean) return;
      const oldName = currentZonas[idx];
      const next = currentZonas.map((z, i) => (i === idx ? clean : z));
      saveZonasForInstalacion(modInstId, next);
      if (oldName && oldName !== clean && currentZonasSchedule[oldName]) {
        const nextSch = { ...currentZonasSchedule };
        nextSch[clean] = nextSch[oldName];
        delete nextSch[oldName];
        saveZonasSchedule(modInstId, nextSch);
      }
      setEditingZonaIdx(null);
      setEditingZonaText('');
    };

    const getEqRangeLabel = (eq: EquipoFrio) => {
      if (typeof eq.tempMin === 'number' && typeof eq.tempMax === 'number') {
        return `${eq.tempMin} °C a ${eq.tempMax} °C`;
      }
      const fallback = evaluateTemp(eq.name, 0, db.limits, eq);
      if (fallback.min !== undefined && fallback.max !== undefined) {
        return `${fallback.min} °C a ${fallback.max} °C (regla general)`;
      }
      return 'Sin rango asignado';
    };

    const statusOptionsForRecord = (rec: AppccRecord): string[] | null => {
      if (rec.type === 'temperaturas' || rec.type === 'temp_tienda') return ['Sí', 'No'];
      if (rec.type === 'limpieza' || rec.type === 'limpieza_tienda') {
        return ['Conforme', 'No conforme', 'Pendiente crítico'];
      }
      if (rec.type === 'gluten' || rec.type === 'checklist' || rec.type === 'agua' || rec.type === 'plagas') {
        return ['Conforme', 'No conforme'];
      }
      if (rec.type === 'recepcion' || rec.type === 'recepcion_tienda') {
        return ['Conforme', 'No conforme'];
      }
      if (rec.type === 'nc') return ['Abierta', 'En curso', 'Cerrada'];
      if (rec.type === 'ot' || rec.type === 'ot_cierre') return ['Pendiente', 'En curso', 'Cerrada'];
      return null;
    };

    return (
      <div className="space-y-6">
        {/* Cabecera única: Selección de instalación + 3 pestañas claras */}
        <div className="rounded-xl border border-stone-200 bg-white p-4 sm:p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-zinc-900">Gestión y modificaciones por instalación</h3>
              <p className="text-xs text-zinc-500">
                Elige primero la sede para configurar sus equipos con límites térmicos, sus zonas de limpieza o corregir registros.
              </p>
            </div>
            <div
              role="tablist"
              aria-label="Apartados de modificaciones"
              className="grid grid-cols-3 gap-1.5 rounded-xl border border-stone-200 bg-stone-50 p-1"
            >
              {(
                [
                  ['equipos', 'Equipos y límites'],
                  ['zonas', 'Zonas de limpieza'],
                  ['registros', 'Corregir registros'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={modTab === k}
                  onClick={() => setModTab(k)}
                  className={`touch-press min-h-[40px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    modTab === k ? 'bg-[#7C2D50] text-white' : 'text-zinc-700 hover:bg-white'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-600 mb-2">
              Instalación seleccionada
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {db.instalaciones.map((inst) => {
                const active = inst.id === modInstId;
                const eqCount = db.equipos.filter((e) => e.instalacionId === inst.id && e.active).length;
                const zCount = (db.zonasByInst[inst.id] || []).length;
                return (
                  <button
                    key={inst.id}
                    type="button"
                    onClick={() => {
                      setModInstId(inst.id);
                      setRegAllInsts(false);
                      setEditingZonaIdx(null);
                      if (editingEqId) resetEqForm();
                    }}
                    className={`touch-press min-h-[54px] rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                      active
                        ? 'border-[#7C2D50] bg-[#FDF2F6] text-zinc-900'
                        : 'border-stone-200 bg-white text-zinc-700 hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold truncate">{inst.name}</span>
                      <span className="text-[11px] font-mono text-zinc-500 shrink-0">{inst.code}</span>
                    </div>
                    <div className="text-xs text-zinc-500 mt-0.5 tabular-nums">
                      {eqCount} equipos · {zCount} zonas
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* PESTAÑA 1: EQUIPOS Y LÍMITES INTEGRADOS */}
        {modTab === 'equipos' && (
          <div className="space-y-5">
            {canManage && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newEqName.trim()) return;
                  const minNum = eqTempMin.trim() !== '' ? Number(eqTempMin) : null;
                  const maxNum = eqTempMax.trim() !== '' ? Number(eqTempMax) : null;
                  if (minNum !== null && maxNum !== null && minNum > maxNum) {
                    notify('La temperatura mínima no puede superar la máxima.', 'error');
                    return;
                  }
                  saveEquipo({
                    id: editingEqId || undefined,
                    name: newEqName.trim(),
                    instalacionId: modInstId,
                    tipo: newEqTipo,
                    tempMin: minNum,
                    tempMax: maxNum,
                    frecuenciaCalibracion: eqCalFreq,
                    patronCalibracion: eqPatron,
                    notas: eqNotas,
                    active: eqActive,
                  });
                  resetEqForm();
                }}
                className="rounded-xl border border-stone-200 bg-white p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-stone-200">
                  <div>
                    <h4 className="text-sm font-bold text-zinc-900">
                      {editingEqId ? 'Editar equipo y límites' : `Nuevo equipo en ${selectedInst?.name || 'sede'}`}
                    </h4>
                    <p className="text-xs text-zinc-500">
                      Al elegir el tipo se proponen los límites térmicos y el patrón; ajústalos si este equipo requiere un rango específico.
                    </p>
                  </div>
                  <Thermometer className="h-5 w-5 text-[#7C2D50] shrink-0" />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-5">
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Nombre del equipo *</label>
                    <input
                      type="text"
                      required
                      value={newEqName}
                      onChange={(e) => setNewEqName(e.target.value)}
                      placeholder="Ej. Cámara pastelería 2"
                      className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Tipo de equipo</label>
                    <select
                      value={newEqTipo}
                      onChange={(e) => {
                        const tipo = e.target.value;
                        setNewEqTipo(tipo);
                        const defs = defaultLimitsForEquipoTipo(tipo);
                        setEqTempMin(String(defs.min));
                        setEqTempMax(String(defs.max));
                        if (!editingEqId) setEqPatron(defs.patron);
                      }}
                      className="w-full h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm"
                    >
                      <option value="Frío positivo">Frío positivo</option>
                      <option value="Frío negativo">Frío negativo</option>
                      <option value="Ultracongelación">Ultracongelación</option>
                      <option value="Abatidor">Abatidor</option>
                      <option value="Vitrina">Vitrina / Expositor</option>
                      <option value="Obrador">Obrador ambiente</option>
                      <option value="Fermentadora">Fermentadora</option>
                      <option value="Horno">Horno / Calor</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Límite mín (°C)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={eqTempMin}
                      onChange={(e) => setEqTempMin(e.target.value)}
                      className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Límite máx (°C)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={eqTempMax}
                      onChange={(e) => setEqTempMax(e.target.value)}
                      className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Sonda / patrón de calibración</label>
                    <input
                      type="text"
                      value={eqPatron}
                      onChange={(e) => setEqPatron(e.target.value)}
                      placeholder="Ej. Sonda cámara / agua-hielo 0 °C"
                      className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Calibración</label>
                    <select
                      value={eqCalFreq}
                      onChange={(e) => setEqCalFreq(e.target.value as CalibrationFrequency)}
                      className="w-full h-11 rounded-xl border border-stone-300 bg-white px-2.5 text-sm"
                    >
                      <option value="semanal">Semanal</option>
                      <option value="mensual">Mensual</option>
                      <option value="trimestral">Trimestral</option>
                      <option value="anual">Anual</option>
                    </select>
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Ubicación / notas técnicas</label>
                    <input
                      type="text"
                      value={eqNotas}
                      onChange={(e) => setEqNotas(e.target.value)}
                      placeholder="Opcional: pasillo obrador, revisión semanal de burlete…"
                      className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2 flex gap-2">
                    {editingEqId && (
                      <button
                        type="button"
                        onClick={resetEqForm}
                        className="touch-press h-11 flex-1 rounded-xl border border-stone-300 px-3 text-xs font-semibold text-zinc-700 hover:bg-stone-50"
                      >
                        Cancelar
                      </button>
                    )}
                    <button
                      type="submit"
                      className="touch-press h-11 flex-1 rounded-xl bg-[#7C2D50] px-4 text-xs font-semibold text-white hover:bg-[#642340]"
                    >
                      {editingEqId ? 'Actualizar' : 'Añadir equipo'}
                    </button>
                  </div>
                </div>

                {editingEqId && (
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-700">
                    <input
                      type="checkbox"
                      checked={eqActive}
                      onChange={(e) => setEqActive(e.target.checked)}
                      className="h-4 w-4 accent-[#7C2D50]"
                    />
                    Equipo activo en formularios de temperatura
                  </label>
                )}
              </form>
            )}

            {/* Lista de equipos de la sede */}
            <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
              <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
                <h4 className="text-sm font-bold text-zinc-900">
                  Equipos configurados en {selectedInst?.name || 'esta sede'} ({instEquipos.length})
                </h4>
              </div>
              {instEquipos.length === 0 ? (
                <div className="px-5 py-8 text-center text-sm text-zinc-500">
                  No hay equipos dados de alta en esta instalación todavía. Usa el formulario superior para añadir el primero.
                </div>
              ) : (
                <div className="divide-y divide-stone-200">
                  {instEquipos.map((eq) => (
                    <div
                      key={eq.id}
                      className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-zinc-900">{eq.name}</span>
                          {!eq.active && (
                            <span className="text-xs font-semibold text-zinc-400">· Pausado</span>
                          )}
                        </div>
                        <div className="text-xs text-zinc-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{eq.tipo}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-semibold tabular-nums text-[#7C2D50]">
                            {getEqRangeLabel(eq)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">Cal.: {eq.frecuenciaCalibracion || 'mensual'}</span>
                          {eq.patronCalibracion && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{eq.patronCalibracion}</span>
                            </>
                          )}
                        </div>
                        {eq.notas && <div className="text-xs text-zinc-500">{eq.notas}</div>}
                      </div>
                      {canManage && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditEquipo(eq)}
                            className="touch-compact h-9 rounded-lg border border-stone-300 bg-white px-3 text-xs font-semibold text-zinc-800 hover:bg-stone-50 inline-flex items-center gap-1"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Editar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              saveEquipo({ ...eq, active: !eq.active })
                            }
                            className="touch-compact h-9 rounded-lg border border-stone-200 bg-stone-50 px-3 text-xs font-medium text-zinc-700 hover:bg-stone-100"
                          >
                            {eq.active ? 'Pausar' : 'Activar'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDelete({ kind: 'equipo', id: eq.id, label: eq.name })
                            }
                            className="touch-compact h-9 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                          >
                            Eliminar
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Reglas generales de respaldo y tolerancia de pesadas (opcional/colapsable) */}
            {canManage && (
              <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowGlobalLimits((v) => !v)}
                  className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-stone-50/70"
                >
                  <div>
                    <div className="text-sm font-bold text-zinc-900">
                      Tolerancia de pesadas y reglas térmicas generales
                    </div>
                    <div className="text-xs text-zinc-500">
                      Desvío máximo en pesadas (± <span className="font-mono tabular-nums">{limDraft.pesadaPct}%</span>) y umbrales automáticos por tipo de equipo.
                    </div>
                  </div>
                  {showGlobalLimits ? (
                    <ChevronUp className="h-4 w-4 text-zinc-500 shrink-0" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-zinc-500 shrink-0" />
                  )}
                </button>

                {showGlobalLimits && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveLimits(limDraft);
                    }}
                    className="border-t border-stone-200 p-5 space-y-4"
                  >
                    <div className="space-y-2">
                      {limDraft.temp.map((rule, idx) => (
                        <div
                          key={rule.id}
                          className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg border border-stone-200 p-2.5"
                        >
                          <input
                            type="text"
                            value={rule.label}
                            onChange={(e) =>
                              setLimDraft((p) => ({
                                ...p,
                                temp: p.temp.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r)),
                              }))
                            }
                            className="sm:col-span-4 h-9 rounded-lg border border-stone-300 px-2.5 text-xs font-medium"
                          />
                          <input
                            type="text"
                            value={rule.match}
                            onChange={(e) =>
                              setLimDraft((p) => ({
                                ...p,
                                temp: p.temp.map((r, i) => (i === idx ? { ...r, match: e.target.value } : r)),
                              }))
                            }
                            className="sm:col-span-3 h-9 rounded-lg border border-stone-300 px-2.5 text-xs font-mono"
                          />
                          <div className="sm:col-span-2 flex items-center gap-1">
                            <span className="text-xs text-zinc-500">Mín</span>
                            <input
                              type="number"
                              step="0.5"
                              value={rule.min}
                              onChange={(e) =>
                                setLimDraft((p) => ({
                                  ...p,
                                  temp: p.temp.map((r, i) => (i === idx ? { ...r, min: Number(e.target.value) } : r)),
                                }))
                              }
                              className="w-full h-9 rounded-lg border border-stone-300 px-2 text-xs font-mono tabular-nums"
                            />
                          </div>
                          <div className="sm:col-span-2 flex items-center gap-1">
                            <span className="text-xs text-zinc-500">Máx</span>
                            <input
                              type="number"
                              step="0.5"
                              value={rule.max}
                              onChange={(e) =>
                                setLimDraft((p) => ({
                                  ...p,
                                  temp: p.temp.map((r, i) => (i === idx ? { ...r, max: Number(e.target.value) } : r)),
                                }))
                              }
                              className="w-full h-9 rounded-lg border border-stone-300 px-2 text-xs font-mono tabular-nums"
                            />
                          </div>
                          <label className="sm:col-span-1 flex items-center justify-end gap-1.5 text-xs">
                            <input
                              type="checkbox"
                              checked={rule.active}
                              onChange={(e) =>
                                setLimDraft((p) => ({
                                  ...p,
                                  temp: p.temp.map((r, i) => (i === idx ? { ...r, active: e.target.checked } : r)),
                                }))
                              }
                              className="accent-[#7C2D50]"
                            />
                            Act.
                          </label>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-stone-200">
                      <div className="flex items-center gap-3">
                        <Scale className="h-4 w-4 text-zinc-500" />
                        <span className="text-xs font-medium text-zinc-800">Tolerancia desvío pesadas (± %):</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0.5"
                          value={limDraft.pesadaPct}
                          onChange={(e) => setLimDraft((p) => ({ ...p, pesadaPct: Number(e.target.value) }))}
                          className="w-24 h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono tabular-nums"
                        />
                      </div>
                      <button
                        type="submit"
                        className="touch-press h-10 rounded-xl bg-[#7C2D50] px-5 text-xs font-semibold text-white hover:bg-[#642340]"
                      >
                        Guardar reglas generales
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        )}

        {/* PESTAÑA 2: ZONAS DE LIMPIEZA TÁCTILES */}
        {modTab === 'zonas' && (
          <div className="rounded-xl border border-stone-200 bg-white p-5 space-y-5">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-stone-200">
              <div>
                <h4 className="text-sm font-bold text-zinc-900">
                  Zonas de limpieza de {selectedInst?.name || 'la sede'} ({currentZonas.length})
                </h4>
                <p className="text-xs text-zinc-500">
                  Añade zonas en un toque o escribe una nueva. Los cambios se guardan al instante en todos los dispositivos.
                </p>
              </div>
              <Sparkles className="h-5 w-5 text-[#7C2D50] shrink-0" />
            </div>

            {canManage && (
              <>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addZona(newZonaInput, newZonaFreq);
                  }}
                  className="flex flex-col sm:flex-row gap-2.5"
                >
                  <input
                    type="text"
                    value={newZonaInput}
                    onChange={(e) => setNewZonaInput(e.target.value)}
                    placeholder="Nombre de la nueva zona (ej. Sala laminado, Cámaras 2…)"
                    className="flex-1 h-11 rounded-xl border border-stone-300 px-3.5 text-sm"
                  />
                  <select
                    aria-label="Frecuencia de limpieza"
                    value={newZonaFreq}
                    onChange={(e) => setNewZonaFreq(e.target.value as CleaningFrequency)}
                    className="h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm font-medium text-zinc-800"
                  >
                    <option value="turno">Por turno</option>
                    <option value="diaria">Diaria</option>
                    <option value="semanal">Semanal</option>
                    <option value="mensual">Mensual</option>
                  </select>
                  <button
                    type="submit"
                    className="touch-press h-11 rounded-xl bg-[#7C2D50] px-5 text-xs font-semibold text-white hover:bg-[#642340] inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Añadir zona</span>
                  </button>
                </form>

                {availableZoneSuggestions.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-zinc-600">
                      Incorporación rápida con 1 toque:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {availableZoneSuggestions.map((sug) => (
                        <button
                          key={sug}
                          type="button"
                          onClick={() => addZona(sug, newZonaFreq)}
                          className="touch-press min-h-[40px] rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:border-[#7C2D50] hover:bg-[#FDF2F6] inline-flex items-center gap-1.5"
                        >
                          <Plus className="h-3.5 w-3.5 text-[#7C2D50]" />
                          <span>{sug}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {currentZonas.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-zinc-500">
                Esta sede no tiene zonas de limpieza asignadas. Añade una arriba o pulsa cualquier sugerencia.
              </div>
            ) : (
              <div className="divide-y divide-stone-200 rounded-xl border border-stone-200">
                {currentZonas.map((z, idx) => (
                  <div
                    key={`${z}-${idx}`}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-2.5"
                  >
                    {editingZonaIdx === idx ? (
                      <div className="flex-1 flex items-center gap-2 min-w-[200px]">
                        <input
                          type="text"
                          value={editingZonaText}
                          onChange={(e) => setEditingZonaText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              saveRenamedZona(idx);
                            }
                          }}
                          className="flex-1 h-10 rounded-lg border border-[#7C2D50] px-3 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => saveRenamedZona(idx)}
                          className="touch-compact h-10 rounded-lg bg-[#7C2D50] px-3 text-xs font-semibold text-white"
                        >
                          Guardar
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingZonaIdx(null)}
                          className="touch-compact h-10 rounded-lg border border-stone-300 px-3 text-xs text-zinc-700"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono text-xs text-zinc-400 tabular-nums w-5">
                          {idx + 1}.
                        </span>
                        <span className="text-sm font-semibold text-zinc-900 truncate">{z}</span>
                      </div>
                    )}

                    {canManage && editingZonaIdx !== idx && (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <select
                          aria-label={`Frecuencia para ${z}`}
                          value={currentZonasSchedule[z] || 'diaria'}
                          onChange={(e) => updateZoneFrequency(z, e.target.value as CleaningFrequency)}
                          className="h-9 rounded-lg border border-stone-300 bg-white px-2 text-xs font-medium text-zinc-700"
                        >
                          <option value="turno">Por turno</option>
                          <option value="diaria">Diaria</option>
                          <option value="semanal">Semanal</option>
                          <option value="mensual">Mensual</option>
                        </select>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveZona(idx, -1)}
                          className="touch-compact h-9 w-9 flex items-center justify-center rounded-lg border border-stone-200 text-zinc-600 hover:bg-stone-50 disabled:opacity-30"
                          aria-label="Subir orden"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === currentZonas.length - 1}
                          onClick={() => moveZona(idx, 1)}
                          className="touch-compact h-9 w-9 flex items-center justify-center rounded-lg border border-stone-200 text-zinc-600 hover:bg-stone-50 disabled:opacity-30"
                          aria-label="Bajar orden"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingZonaIdx(idx);
                            setEditingZonaText(z);
                          }}
                          className="touch-compact h-9 rounded-lg border border-stone-300 bg-white px-3 text-xs font-semibold text-zinc-700 hover:bg-stone-50"
                        >
                          Renombrar
                        </button>
                        <button
                          type="button"
                          onClick={() => removeZona(idx)}
                          className="touch-compact h-9 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          Quitar
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* PESTAÑA 3: CORRECCIÓN DE REGISTROS FILTRADA POR INSTALACIÓN */}
        {modTab === 'registros' && (
          <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-zinc-900">
                    Registros en {regAllInsts ? 'todas las instalaciones' : selectedInst?.name || 'esta sede'} ({amendableRecords.length})
                  </h4>
                  <p className="text-xs text-zinc-500">
                    Toda corrección exige motivo y guarda el valor anterior y la sede en el historial de auditoría.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-700">
                  <input
                    type="checkbox"
                    checked={regAllInsts}
                    onChange={(e) => setRegAllInsts(e.target.checked)}
                    className="h-4 w-4 accent-[#7C2D50]"
                  />
                  Mostrar todas las sedes
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-7 relative">
                  <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-3.5" />
                  <input
                    type="search"
                    value={regSearch}
                    onChange={(e) => setRegSearch(e.target.value)}
                    placeholder="Buscar por equipo, zona, producto, lote, operario…"
                    className="w-full h-11 rounded-xl border border-stone-300 pl-9 pr-3 text-sm"
                  />
                </div>
                <select
                  value={regTypeFilter}
                  onChange={(e) => setRegTypeFilter(e.target.value)}
                  className="sm:col-span-5 h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm"
                >
                  <option value="all">Todos los tipos de registro</option>
                  <option value="temperaturas">Temperaturas obrador</option>
                  <option value="temp_tienda">Temperaturas tienda</option>
                  <option value="limpieza">Limpieza obrador</option>
                  <option value="limpieza_tienda">Limpieza tienda</option>
                  <option value="trazabilidad">Trazabilidad / Lotes</option>
                  <option value="recepcion">Recepción materias primas</option>
                  <option value="nc">No conformidades</option>
                  <option value="gluten">Control sin gluten</option>
                  <option value="ot">Órdenes de trabajo</option>
                </select>
              </div>
            </div>

            {/* Vista táctil en tarjetas (< md) */}
            <div className="md:hidden divide-y divide-stone-200">
              {amendableRecords.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-zinc-500">
                  No hay registros que coincidan en esta instalación.
                </div>
              ) : (
                amendableRecords.map((r) => (
                  <div key={r.id} className="p-4 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="text-xs font-mono tabular-nums text-zinc-500">
                        {r.fecha} · {r.instalacionName || 'Sin sede'}
                      </div>
                      <div className="text-sm font-bold text-zinc-900">
                        {TYPE_LABELS[r.type] || r.type} —{' '}
                        {String(r.punto || r.zona || r.producto || r.materia || r.titulo || '—')}
                      </div>
                      <div className="text-xs text-zinc-700">
                        Valor:{' '}
                        <span className="font-semibold">
                          {r.valor != null ? `${r.valor} °C` : String(r.resultado || r.conforme || r.ok || r.estado || '—')}
                        </span>
                        {r.modificaciones?.length ? ` · ${r.modificaciones.length} enmienda(s)` : ''}
                      </div>
                    </div>
                    {canAmend && (
                      <button
                        type="button"
                        onClick={() => {
                          setAmendTarget(r);
                          setAmendInstId(r.instalacionId || modInstId);
                          setAmendFecha(r.fecha || todayStr());
                          setAmendFieldVal(r.valor != null ? String(r.valor) : String(r.obs || ''));
                          setAmendStatusVal(String(r.conforme || r.resultado || r.ok || r.estado || ''));
                          setAmendMotivo('');
                        }}
                        className="touch-press shrink-0 min-h-[40px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-[#7C2D50] inline-flex items-center gap-1"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Corregir</span>
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Vista tabla escritorio (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-stone-50 font-semibold text-zinc-500 border-b border-stone-200">
                  <tr>
                    <th className="px-4 py-2.5">Fecha</th>
                    <th className="px-4 py-2.5">Instalación</th>
                    <th className="px-4 py-2.5">Tipo</th>
                    <th className="px-4 py-2.5">Detalle</th>
                    <th className="px-4 py-2.5">Valor / Estado</th>
                    <th className="px-4 py-2.5">Historial</th>
                    {canAmend && <th className="px-4 py-2.5 text-right">Acción</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {amendableRecords.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-sm text-zinc-500">
                        No hay registros que coincidan en esta instalación.
                      </td>
                    </tr>
                  ) : (
                    amendableRecords.map((r) => (
                      <tr key={r.id} className="hover:bg-stone-50/70">
                        <td className="px-4 py-2.5 font-mono tabular-nums text-zinc-600">{r.fecha}</td>
                        <td className="px-4 py-2.5 text-zinc-700">{r.instalacionName || '—'}</td>
                        <td className="px-4 py-2.5 font-medium text-zinc-800">{TYPE_LABELS[r.type] || r.type}</td>
                        <td className="px-4 py-2.5 text-zinc-900">
                          {String(r.punto || r.zona || r.producto || r.materia || r.titulo || '—')}
                        </td>
                        <td className="px-4 py-2.5 text-zinc-700 font-mono tabular-nums">
                          {r.valor != null ? `${r.valor} °C` : String(r.resultado || r.conforme || r.ok || r.estado || '—')}
                        </td>
                        <td className="px-4 py-2.5 text-zinc-500 font-mono">
                          {r.modificaciones?.length ? `${r.modificaciones.length} enmienda(s)` : 'Original'}
                        </td>
                        {canAmend && (
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setAmendTarget(r);
                                setAmendInstId(r.instalacionId || modInstId);
                                setAmendFecha(r.fecha || todayStr());
                                setAmendFieldVal(r.valor != null ? String(r.valor) : String(r.obs || ''));
                                setAmendStatusVal(
                                  String(r.conforme || r.resultado || r.ok || r.estado || ''),
                                );
                                setAmendMotivo('');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#7C2D50] hover:bg-[#FDF2F6]"
                            >
                              <Edit3 className="h-3 w-3" /> Corregir
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Modal de enmienda auditada (incluye cambio de instalación/sede) */}
        {amendTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const patch: Record<string, unknown> = {};
                  if (amendInstId && amendInstId !== amendTarget.instalacionId) {
                    const instObj = db.instalaciones.find((i) => i.id === amendInstId);
                    patch.instalacionId = amendInstId;
                    if (instObj) patch.instalacionName = instObj.name;
                  }
                  if (amendFecha && amendFecha !== amendTarget.fecha) {
                    patch.fecha = amendFecha;
                  }
                  if (amendTarget.valor != null && amendFieldVal !== '') {
                    const num = Number(amendFieldVal.replace(',', '.'));
                    if (Number.isNaN(num)) {
                      notify('El valor térmico debe ser numérico.', 'error');
                      return;
                    }
                    patch.valor = num;
                  } else if (amendFieldVal !== String(amendTarget.obs || '')) {
                    patch.obs = amendFieldVal;
                  }
                  if (amendStatusVal) {
                    if (amendTarget.conforme != null) patch.conforme = amendStatusVal;
                    else if (amendTarget.resultado != null) patch.resultado = amendStatusVal;
                    else if (amendTarget.ok != null) patch.ok = amendStatusVal;
                    else if (amendTarget.estado != null) patch.estado = amendStatusVal;
                  }
                  if (Object.keys(patch).length === 0) {
                    notify('No se han realizado cambios respecto al registro actual.', 'warn');
                    return;
                  }
                  await amendRecord(amendTarget.id, patch, amendMotivo);
                  setAmendTarget(null);
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Error', 'error');
                }
              }}
              className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white p-5 space-y-4 max-h-[92vh] overflow-y-auto"
            >
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-stone-200">
                <div>
                  <h4 className="text-base font-bold text-zinc-900">Enmienda auditada de registro</h4>
                  <p className="text-xs text-zinc-500">
                    {TYPE_LABELS[amendTarget.type]} · {String(amendTarget.punto || amendTarget.zona || amendTarget.producto || amendTarget.titulo || '')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAmendTarget(null)}
                  className="touch-compact h-9 w-9 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-stone-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Instalación / Sede</label>
                  <select
                    value={amendInstId}
                    onChange={(e) => setAmendInstId(e.target.value)}
                    className="w-full h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm"
                  >
                    {db.instalaciones.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Fecha</label>
                  <input
                    type="date"
                    required
                    value={amendFecha}
                    onChange={(e) => setAmendFecha(e.target.value)}
                    className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  {amendTarget.valor != null ? 'Valor térmico corregido (°C)' : 'Observaciones corregidas'}
                </label>
                <input
                  type="text"
                  value={amendFieldVal}
                  onChange={(e) => setAmendFieldVal(e.target.value)}
                  className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm font-mono"
                />
              </div>

              {amendStatusVal && (
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Estado / Dictamen</label>
                  {statusOptionsForRecord(amendTarget) ? (
                    <select
                      value={amendStatusVal}
                      onChange={(e) => setAmendStatusVal(e.target.value)}
                      className="w-full h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm"
                    >
                      {statusOptionsForRecord(amendTarget)!.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt === 'Sí' ? 'Sí (Conforme)' : opt === 'No' ? 'No (Fuera de límite)' : opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={amendStatusVal}
                      onChange={(e) => setAmendStatusVal(e.target.value)}
                      className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm"
                    />
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Motivo obligatorio *</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={amendMotivo}
                  onChange={(e) => setAmendMotivo(e.target.value)}
                  placeholder="Ej. Error al seleccionar sede o lectura de sonda digital"
                  className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm"
                />
              </div>

              {amendTarget.modificaciones && amendTarget.modificaciones.length > 0 && (
                <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 space-y-1.5">
                  <div className="text-xs font-semibold text-zinc-700">
                    Enmiendas previas ({amendTarget.modificaciones.length})
                  </div>
                  <div className="space-y-1 max-h-28 overflow-y-auto text-[11px] text-zinc-600">
                    {amendTarget.modificaciones.map((m, i) => (
                      <div key={i}>
                        <span className="font-mono">{fmtDateTime(m.ts)}</span> · {m.por}: {m.motivo}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAmendTarget(null)}
                  className="touch-press h-11 rounded-xl border border-stone-300 px-4 text-sm font-medium text-zinc-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="touch-press h-11 rounded-xl bg-[#7C2D50] px-5 text-sm font-semibold text-white hover:bg-[#642340]"
                >
                  Guardar enmienda
                </button>
              </div>
            </form>
          </div>
        )}
        {confirmDeleteModal}
      </div>
    );
  }

  // ==============================================================
  // 2. EQUIPOS Y CALIBRACIÓN
  // ==============================================================
  if (mode === 'equipos') {
    const calRows = db.records.filter((r) => r.type === 'equipos').slice(0, 40);
    const calSchedule = computeEquipmentCalibrations(db.equipos, db.records);
    return (
      <div className="space-y-6">
        {calSchedule.length > 0 && (
          <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
            <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-zinc-900">Plan de calibraciones por equipo</h4>
                <p className="text-xs text-zinc-500">
                  Seguimiento de caducidad según frecuencia semanal, mensual, trimestral o anual.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-zinc-500">
                {calSchedule.filter((c) => c.dueStatus === 'vencida').length} vencida(s)
              </span>
            </div>
            <div className="divide-y divide-stone-200">
              {calSchedule.slice(0, 12).map((item) => (
                <div
                  key={item.equipo.id}
                  className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-zinc-900">{item.equipo.name}</span>
                      <span
                        className={`text-xs font-semibold ${
                          item.dueStatus === 'vencida'
                            ? 'text-rose-700'
                            : item.dueStatus === 'proxima'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {item.dueStatus === 'vencida'
                          ? 'Vencida / sin registro'
                          : item.dueStatus === 'proxima'
                            ? 'Próxima a vencer'
                            : 'Al día'}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-500">
                      Frecuencia: <span className="capitalize font-medium">{item.frecuencia}</span> · Última:{' '}
                      <span className="font-mono tabular-nums">{item.lastDate || 'Nunca'}</span>
                      {item.equipo.patronCalibracion ? ` · Patrón: ${item.equipo.patronCalibracion}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCalEquipo(item.equipo.name);
                      if (item.equipo.patronCalibracion) setCalPatron(item.equipo.patronCalibracion);
                    }}
                    className="touch-compact shrink-0 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#7C2D50] hover:bg-[#FDF2F6]"
                  >
                    Seleccionar para calibrar
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await addRecord('equipos', {
              fecha: todayStr(),
              equipo: calEquipo,
              patron: calPatron,
              desvio: Number(calDesvio),
              resultado: calRes,
              obs: calObs.trim(),
            });
            notify(`Calibración registrada: ${calEquipo}`);
            setCalObs('');
          }}
          className="rounded-xl border border-stone-200 bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-stone-200">
            <div>
              <h3 className="text-base font-bold text-zinc-900">Verificación y calibración de equipos</h3>
              <p className="text-xs text-zinc-500">Básculas de obrador, termómetros de pincho y sondas de cámaras.</p>
            </div>
            <Wrench className="h-5 w-5 text-[#7C2D50]" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              required
              value={calEquipo}
              onChange={(e) => setCalEquipo(e.target.value)}
              placeholder="Equipo (ej. Báscula 1)"
              className="h-10 rounded-lg border border-stone-300 px-3 text-sm"
            />
            <input
              type="text"
              value={calPatron}
              onChange={(e) => setCalPatron(e.target.value)}
              placeholder="Patrón (ej. Agua-hielo 0 °C / Pesa 1 kg)"
              className="h-10 rounded-lg border border-stone-300 px-3 text-sm"
            />
            <input
              type="number"
              step="0.01"
              value={calDesvio}
              onChange={(e) => setCalDesvio(e.target.value)}
              placeholder="Desvío"
              className="h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono"
            />
            <select
              value={calRes}
              onChange={(e) => setCalRes(e.target.value as 'Conforme' | 'Ajustado' | 'Fuera servicio')}
              className="h-10 rounded-lg border border-stone-300 bg-white px-3 text-sm"
            >
              <option value="Conforme">Conforme</option>
              <option value="Ajustado">Ajustado</option>
              <option value="Fuera servicio">Fuera de servicio</option>
            </select>
          </div>
          <div className="flex gap-3">
            <input
              type="text"
              value={calObs}
              onChange={(e) => setCalObs(e.target.value)}
              placeholder="Notas o nº certificado de calibración externa"
              className="flex-1 h-10 rounded-lg border border-stone-300 px-3 text-sm"
            />
            <button type="submit" className="h-10 rounded-lg bg-[#7C2D50] px-5 text-sm font-semibold text-white">
              Registrar calibración
            </button>
          </div>
        </form>

        <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stone-200">
            <h4 className="text-sm font-semibold text-zinc-900">Historial de calibraciones ({calRows.length})</h4>
          </div>
          <div className="divide-y divide-stone-200">
            {calRows.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-zinc-500">Sin verificaciones registradas.</div>
            ) : (
              calRows.map((r) => (
                <div key={r.id} className="px-5 py-3 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-semibold text-zinc-900">{String(r.equipo)}</div>
                    <div className="text-xs text-zinc-500">
                      {r.fecha} · Patrón: {String(r.patron)} · Desvío: {String(r.desvio ?? 0)}
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-emerald-700">{String(r.resultado)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  // ==============================================================
  // 3. INSTALACIONES
  // ==============================================================
  if (mode === 'instalaciones') {
    return (
      <div className="space-y-6">
        {canManage && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!instName.trim()) return;
              saveInstalacion({
                name: instName.trim(),
                code: instCode.trim() || instName.slice(0, 6).toUpperCase(),
                tipo: instTipo,
                direccion: instDir.trim(),
              });
              setInstName('');
              setInstCode('');
              setInstDir('');
            }}
            className="rounded-xl border border-stone-200 bg-white p-5 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-bold text-zinc-900">Alta de instalaciones / sedes</h3>
                <p className="text-xs text-zinc-500">Obradores, puntos de venta y almacenes con equipos y zonas propias.</p>
              </div>
              <Building2 className="h-5 w-5 text-[#7C2D50]" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <input
                type="text"
                required
                value={instName}
                onChange={(e) => setInstName(e.target.value)}
                placeholder="Nombre sede (ej. Tienda Salamanca)"
                className="sm:col-span-4 h-10 rounded-lg border border-stone-300 px-3 text-sm"
              />
              <input
                type="text"
                value={instCode}
                onChange={(e) => setInstCode(e.target.value)}
                placeholder="Código (ej. SALA)"
                className="sm:col-span-2 h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono uppercase"
              />
              <select
                value={instTipo}
                onChange={(e) => setInstTipo(e.target.value as 'obrador' | 'tienda' | 'almacen')}
                className="sm:col-span-2 h-10 rounded-lg border border-stone-300 bg-white px-2 text-sm"
              >
                <option value="obrador">Obrador</option>
                <option value="tienda">Tienda</option>
                <option value="almacen">Almacén</option>
              </select>
              <input
                type="text"
                value={instDir}
                onChange={(e) => setInstDir(e.target.value)}
                placeholder="Dirección"
                className="sm:col-span-4 h-10 rounded-lg border border-stone-300 px-3 text-sm"
              />
            </div>
            <div className="flex justify-end">
              <button type="submit" className="h-10 rounded-lg bg-[#7C2D50] px-5 text-sm font-semibold text-white">
                Añadir instalación
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {db.instalaciones.map((inst) => (
            <div key={inst.id} className="rounded-xl border border-stone-200 bg-white p-4 flex items-start justify-between">
              <div>
                <div className="text-xs font-mono text-zinc-500">
                  {inst.code} · {inst.tipo.toUpperCase()}
                </div>
                <div className="text-base font-bold text-zinc-900">{inst.name}</div>
                <div className="text-xs text-zinc-500 mt-0.5">{inst.direccion || 'Sin dirección'}</div>
              </div>
              {canManage && inst.id !== 'inst_ventilla' && (
                <button
                  type="button"
                  onClick={() =>
                    setConfirmDelete({ kind: 'instalacion', id: inst.id, label: inst.name })
                  }
                  className="touch-compact h-9 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  Eliminar
                </button>
              )}
            </div>
          ))}
        </div>
        {confirmDeleteModal}
      </div>
    );
  }

  // ==============================================================
  // 4. RECETAS MAESTRAS
  // ==============================================================
  if (mode === 'recetas') {
    const startEdit = (r: Receta) => {
      setEditingRecId(r.id);
      setRecProd(r.producto);
      setRecSiglas(r.siglas);
      setRecPesoG(String(r.pesoUnitarioG || 500));
      setRecNotas(r.notas || '');
      setRecAlergenos(r.alergenos || []);
      setRecIngs(r.ingredientes.length ? r.ingredientes : [{ nombre: '', cantidadTeorica: 1 }]);
    };

    const handleCsvUpload = async (file: File | undefined) => {
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = parseRecipesCsv(text);
        if (!parsed.length) {
          notify('No se encontraron filas válidas en el archivo CSV.', 'warn');
          return;
        }
        const count = importRecipesCsv(parsed);
        notify(`Importación CSV completada: ${count} receta(s) incorporadas o actualizadas.`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error leyendo archivo CSV', 'error');
      }
    };

    return (
      <div className="space-y-6">
        {canManage && (
          <div className="rounded-xl border border-stone-200 bg-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-zinc-900">Importación masiva de recetas por CSV</div>
              <div className="text-[11px] text-zinc-500">
                Descarga la plantilla compatible con Excel y sube múltiples escandallos sin gluten de una sola vez.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadTextFile('plantilla_recetas_obrador.csv', buildRecipesCsvTemplate(), 'text/csv;charset=utf-8')
                }
                className="touch-compact inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-stone-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Plantilla CSV</span>
              </button>
              <label className="touch-compact inline-flex items-center gap-1.5 rounded-lg bg-[#7C2D50] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#642340] cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                <span>Importar CSV</span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    void handleCsvUpload(f);
                  }}
                />
              </label>
            </div>
          </div>
        )}

        {canManage && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!recProd.trim()) return;
              saveReceta({
                id: editingRecId || undefined,
                producto: recProd.trim(),
                siglas: recSiglas.trim() || makeSiglas(recProd),
                pesoUnitarioG: Number(recPesoG) || undefined,
                notas: recNotas.trim(),
                alergenos: recAlergenos,
                ingredientes: recIngs,
              });
              setEditingRecId(null);
              setRecProd('');
              setRecSiglas('');
              setRecNotas('');
              setRecAlergenos([]);
              setRecIngs([{ nombre: 'Harina de arroz', cantidadTeorica: 5 }]);
            }}
            className="rounded-xl border border-stone-200 bg-white p-5 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-bold text-zinc-900">
                  {editingRecId ? 'Editar receta maestra' : 'Nueva receta maestra sin gluten'}
                </h3>
                <p className="text-xs text-zinc-500">Define ingredientes en kg base, siglas para lote PT, gramaje y alérgenos.</p>
              </div>
              <BookOpen className="h-5 w-5 text-[#7C2D50]" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Producto *</label>
                <input
                  type="text"
                  required
                  value={recProd}
                  onChange={(e) => {
                    setRecProd(e.target.value);
                    if (!editingRecId) setRecSiglas(makeSiglas(e.target.value));
                  }}
                  placeholder="Ej. Palmera chocolate SG"
                  className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Siglas lote</label>
                <input
                  type="text"
                  value={recSiglas}
                  onChange={(e) => setRecSiglas(e.target.value.toUpperCase())}
                  className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono uppercase"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Peso ud (g)</label>
                <input
                  type="number"
                  value={recPesoG}
                  onChange={(e) => setRecPesoG(e.target.value)}
                  className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-zinc-700 mb-1">Notas proceso</label>
                <input
                  type="text"
                  value={recNotas}
                  onChange={(e) => setRecNotas(e.target.value)}
                  className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
                />
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold uppercase tracking-wider text-zinc-600 mb-2">
                Alérgenos declarados (producto exento de gluten &lt; 20 ppm)
              </span>
              <div className="flex flex-wrap gap-2">
                {ALLERGEN_CATALOG.map((al) => {
                  const checked = recAlergenos.includes(al);
                  return (
                    <label
                      key={al}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'border-[#7C2D50] bg-[#FDF2F6] text-[#7C2D50] font-semibold'
                          : 'border-stone-200 bg-stone-50 text-zinc-700 hover:bg-stone-100'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setRecAlergenos((prev) =>
                            prev.includes(al) ? prev.filter((x) => x !== al) : [...prev, al],
                          )
                        }
                        className="accent-[#7C2D50]"
                      />
                      <span>{al}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-600">
                  Ingredientes base (kg)
                </span>
                <button
                  type="button"
                  onClick={() => setRecIngs((prev) => [...prev, { nombre: '', cantidadTeorica: 1 }])}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#7C2D50] hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" /> Añadir ingrediente
                </button>
              </div>
              {recIngs.map((ing, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    required
                    value={ing.nombre}
                    onChange={(e) =>
                      setRecIngs((prev) => prev.map((x, i) => (i === idx ? { ...x, nombre: e.target.value } : x)))
                    }
                    placeholder="Nombre ingrediente"
                    className="flex-1 h-9 rounded-lg border border-stone-300 px-3 text-sm"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={ing.cantidadTeorica}
                    onChange={(e) =>
                      setRecIngs((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, cantidadTeorica: Number(e.target.value) } : x)),
                      )
                    }
                    className="w-28 h-9 rounded-lg border border-stone-300 px-3 text-sm font-mono text-right"
                  />
                  <span className="text-xs text-zinc-500">kg</span>
                  {recIngs.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setRecIngs((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 text-zinc-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2">
              {editingRecId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingRecId(null);
                    setRecProd('');
                    setRecAlergenos([]);
                  }}
                  className="h-10 rounded-lg border border-stone-300 px-4 text-sm"
                >
                  Cancelar
                </button>
              )}
              <button type="submit" className="h-10 rounded-lg bg-[#7C2D50] px-5 text-sm font-semibold text-white">
                {editingRecId ? 'Actualizar receta' : 'Guardar receta'}
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {db.recetas.map((r) => (
            <div key={r.id} className="rounded-xl border border-stone-200 bg-white p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-xs font-mono font-bold text-[#7C2D50]">{r.siglas}</span>
                  {r.pesoUnitarioG && (
                    <span className="text-xs text-zinc-500 ml-2">· {r.pesoUnitarioG} g/ud</span>
                  )}
                  <h4 className="text-sm font-bold text-zinc-900">{r.producto}</h4>
                </div>
                {canManage && (
                  <div className="flex items-center gap-2 text-xs">
                    <button type="button" onClick={() => startEdit(r)} className="font-semibold text-[#7C2D50]">
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDelete({ kind: 'receta', id: r.id, label: r.producto })
                      }
                      className="text-rose-700"
                    >
                      Eliminar
                    </button>
                  </div>
                )}
              </div>
              <div className="text-xs text-zinc-600">
                {r.ingredientes.map((i) => `${i.nombre} (${i.cantidadTeorica} kg)`).join(' · ')}
              </div>
              <div className="text-[11px] text-zinc-500 pt-0.5">
                <span className="font-semibold text-emerald-800">Sin gluten</span> · Alérgenos:{' '}
                {r.alergenos && r.alergenos.length > 0 ? r.alergenos.join(', ') : 'Ninguno adicional'}
              </div>
            </div>
          ))}
        </div>
        {confirmDeleteModal}
      </div>
    );
  }

  // ==============================================================
  // 5. TRABAJADORES Y PIN (PINs estrictamente exclusivos de Calidad)
  // ==============================================================
  if (mode === 'trabajadores') {
    const toggleDept = (d: RoleId) => {
      setWDeptos((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
    };

    const vaultEntriesCount = Object.keys(pinVault).length;

    const handleUnlockLocalVault = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!vaultUnlockPin.trim()) return;
      setVaultUnlockBusy(true);
      try {
        const ok = await unlockPinVaultWithPin(vaultUnlockPin.trim());
        if (ok) {
          notify('Bóveda de PINs desbloqueada para Responsable de Calidad');
          setVaultUnlockPin('');
        } else {
          notify('PIN de Calidad incorrecto o sin bóveda local cifrada.', 'error');
        }
      } finally {
        setVaultUnlockBusy(false);
      }
    };

    const handleCopyWorkerPin = async (workerName: string, pin: string) => {
      try {
        await navigator.clipboard.writeText(pin);
        notify(`PIN de ${workerName} copiado al portapapeles`);
      } catch {
        notify('No se pudo copiar automáticamente', 'warn');
      }
    };

    return (
      <div className="space-y-6">
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-start gap-2.5 ${
            canViewPins
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-stone-200 bg-stone-50 text-zinc-700'
          }`}
        >
          {canViewPins ? (
            <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
          ) : (
            <Lock className="h-4 w-4 text-zinc-500 shrink-0 mt-0.5" />
          )}
          <div>
            <span className="font-semibold">
              {canViewPins
                ? 'Bóveda confidencial de PINs activa (exclusivo Responsable de Calidad)'
                : 'Confidencialidad de PINs activa'}
            </span>{' '}
            —{' '}
            {canViewPins
              ? 'Solo tu perfil de Calidad puede consultar, revelar o asignar PINs personales de firma. La consulta temporal se oculta automáticamente a los 15 segundos.'
              : 'Los PINs personales están cifrados y restringidos exclusivamente al perfil de Responsable de Calidad.'}
          </div>
        </div>

        {canViewPins && vaultEntriesCount === 0 && (
          <form
            onSubmit={handleUnlockLocalVault}
            className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="text-xs text-amber-950">
              <div className="font-bold">Bóveda local bloqueada</div>
              <div>
                Introduce tu PIN de Responsable de Calidad para descifrar los PINs del equipo en este terminal.
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                value={vaultUnlockPin}
                onChange={(e) => setVaultUnlockPin(e.target.value.replace(/\D/g, ''))}
                placeholder="PIN Calidad"
                className="w-32 h-10 rounded-lg border border-amber-300 bg-white px-3 text-sm font-mono tracking-widest"
              />
              <button
                type="submit"
                disabled={vaultUnlockBusy || vaultUnlockPin.length < 4}
                className="touch-press h-10 rounded-lg bg-[#7C2D50] px-4 text-xs font-semibold text-white disabled:opacity-45"
              >
                {vaultUnlockBusy ? 'Descifrando…' : 'Desbloquear'}
              </button>
            </div>
          </form>
        )}

        {canManage && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await saveWorker({
                  id: wEditId || undefined,
                  pinHash: wEditId ? db.workers.find((x) => x.id === wEditId)?.pinHash : undefined,
                  nombre: wNombre,
                  deptos: wDeptos,
                  instalacionId: wInst,
                  newPin: canViewPins ? wPin || undefined : undefined,
                });
                setWEditId(null);
                setWNombre('');
                setWPin('');
                setWDeptos(['produccion']);
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Error guardando trabajador', 'error');
              }
            }}
            className="rounded-xl border border-stone-200 bg-white p-5 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-bold text-zinc-900">
                  {wEditId ? 'Editar trabajador' : 'Alta de trabajador autorizado'}
                </h3>
                <p className="text-xs text-zinc-500">
                  El PIN personal habilita el acceso por departamento y la 1ª/2ª firma APPCC.
                </p>
              </div>
              <Users className="h-5 w-5 text-[#7C2D50]" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Nombre completo *</label>
                <input
                  type="text"
                  required
                  value={wNombre}
                  onChange={(e) => setWNombre(e.target.value)}
                  className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Sede habitual</label>
                <select
                  value={wInst}
                  onChange={(e) => setWInst(e.target.value)}
                  className="w-full h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm"
                >
                  {db.instalaciones.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
                </select>
              </div>
              {canViewPins ? (
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    {wEditId ? 'Nuevo PIN (opcional, 4–6 dígitos)' : 'PIN inicial (4–6 dígitos) *'}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    maxLength={6}
                    required={!wEditId}
                    value={wPin}
                    onChange={(e) => setWPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm font-mono tracking-widest"
                  />
                </div>
              ) : (
                <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 flex items-center gap-2 text-xs text-zinc-600">
                  <Lock className="h-4 w-4 text-zinc-400 shrink-0" />
                  <span>La asignación y cambio de PIN es exclusiva de Responsable de Calidad.</span>
                </div>
              )}
            </div>

            <div>
              <span className="block text-xs font-medium text-zinc-700 mb-2">Departamentos autorizados</span>
              <div className="flex flex-wrap gap-2">
                {DEPT_SEEDS.map((d) => {
                  const active = wDeptos.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => toggleDept(d.id)}
                      className={`touch-press min-h-[38px] rounded-xl border px-3 text-xs font-semibold ${
                        active
                          ? 'border-[#7C2D50] bg-[#7C2D50] text-white'
                          : 'border-stone-200 bg-stone-50 text-zinc-700'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              {wEditId && (
                <button
                  type="button"
                  onClick={() => {
                    setWEditId(null);
                    setWNombre('');
                    setWPin('');
                  }}
                  className="touch-press h-11 rounded-xl border border-stone-300 px-4 text-sm"
                >
                  Cancelar
                </button>
              )}
              <button
                type="submit"
                disabled={!wEditId && !canViewPins}
                className="touch-press h-11 rounded-xl bg-[#7C2D50] px-5 text-sm font-semibold text-white disabled:opacity-45"
              >
                Guardar trabajador
              </button>
            </div>
          </form>
        )}

        <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
          {/* Tarjetas táctiles (< md) */}
          <div className="md:hidden divide-y divide-stone-200">
            {db.workers.map((w) => {
              const vaultPin = canViewPins ? pinVault[w.id] : undefined;
              const isRevealed = canViewPins && revealedWorkerId === w.id && Boolean(vaultPin);
              return (
                <div key={w.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-zinc-900">{w.nombre}</div>
                      <div className="text-xs text-zinc-500">
                        {w.deptos.map((id) => DEPT_SEEDS.find((d) => d.id === id)?.label || id).join(' · ')}
                      </div>
                    </div>
                    <span className={`text-xs font-semibold ${w.activo ? 'text-emerald-700' : 'text-zinc-400'}`}>
                      {w.activo ? 'Activo' : 'Inactivo'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {canViewPins ? (
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-zinc-800 inline-flex items-center gap-1">
                          <KeyRound className="h-3.5 w-3.5 text-[#7C2D50]" />
                          {isRevealed ? vaultPin : '••••'}
                        </span>
                        {vaultPin ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setRevealedWorkerId(isRevealed ? null : w.id)}
                              className="touch-compact h-9 rounded-lg border border-stone-300 px-2.5 text-xs font-medium text-zinc-700 inline-flex items-center gap-1"
                            >
                              {isRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                              <span>{isRevealed ? 'Ocultar' : 'Ver'}</span>
                            </button>
                            {isRevealed && (
                              <button
                                type="button"
                                onClick={() => void handleCopyWorkerPin(w.nombre, vaultPin)}
                                className="touch-compact h-9 rounded-lg border border-stone-300 px-2.5 text-xs font-medium text-zinc-700 inline-flex items-center gap-1"
                              >
                                <Copy className="h-3.5 w-3.5" />
                                <span>Copiar</span>
                              </button>
                            )}
                          </>
                        ) : (
                          <span className="text-[11px] text-zinc-500">Edita para asignar</span>
                        )}
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-zinc-500">
                        <Lock className="h-3.5 w-3.5" /> Confidencial (solo Calidad)
                      </span>
                    )}

                    {canManage && (
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setWEditId(w.id);
                            setWNombre(w.nombre);
                            setWDeptos(w.deptos);
                            setWInst(w.instalacionId || 'inst_ventilla');
                            setWPin('');
                          }}
                          className="touch-compact h-9 rounded-lg border border-stone-300 px-3 font-semibold text-[#7C2D50]"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleWorkerActive(w.id)}
                          className="touch-compact h-9 rounded-lg border border-stone-200 px-3 text-zinc-600"
                        >
                          {w.activo ? 'Desactivar' : 'Activar'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Tabla escritorio (>= md) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-50 text-xs font-semibold text-zinc-500 border-b border-stone-200">
                <tr>
                  <th className="px-4 py-2.5">Trabajador</th>
                  <th className="px-4 py-2.5">Departamentos</th>
                  <th className="px-4 py-2.5">PIN</th>
                  <th className="px-4 py-2.5">Estado</th>
                  {canManage && <th className="px-4 py-2.5 text-right">Acciones</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {db.workers.map((w) => {
                  const vaultPin = canViewPins ? pinVault[w.id] : undefined;
                  const isRevealed = canViewPins && revealedWorkerId === w.id && Boolean(vaultPin);
                  return (
                    <tr key={w.id}>
                      <td className="px-4 py-2.5 font-medium text-zinc-900">{w.nombre}</td>
                      <td className="px-4 py-2.5 text-xs text-zinc-600">
                        {w.deptos.map((id) => DEPT_SEEDS.find((d) => d.id === id)?.label || id).join(' · ')}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-zinc-600">
                        {canViewPins ? (
                          <div className="inline-flex items-center gap-2">
                            <span className="font-mono font-semibold text-zinc-900 inline-flex items-center gap-1">
                              <KeyRound className="h-3 w-3 text-[#7C2D50]" />
                              {isRevealed ? vaultPin : '••••'}
                            </span>
                            {vaultPin ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setRevealedWorkerId(isRevealed ? null : w.id)}
                                  className="rounded-md border border-stone-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-stone-50 inline-flex items-center gap-1"
                                >
                                  {isRevealed ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                                  <span>{isRevealed ? 'Ocultar' : 'Ver'}</span>
                                </button>
                                {isRevealed && (
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyWorkerPin(w.nombre, vaultPin)}
                                    className="rounded-md border border-stone-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-stone-50 inline-flex items-center gap-1"
                                  >
                                    <Copy className="h-3 w-3" />
                                    <span>Copiar</span>
                                  </button>
                                )}
                              </>
                            ) : (
                              <span className="text-[11px] text-zinc-400">Rotar al editar</span>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-zinc-500">
                            <Lock className="h-3 w-3" /> Confidencial (solo Calidad)
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs font-semibold">
                        <span className={w.activo ? 'text-emerald-700' : 'text-zinc-400'}>
                          {w.activo ? 'Activo' : 'Inactivo'}
                        </span>
                      </td>
                      {canManage && (
                        <td className="px-4 py-2.5 text-right space-x-3 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setWEditId(w.id);
                              setWNombre(w.nombre);
                              setWDeptos(w.deptos);
                              setWInst(w.instalacionId || 'inst_ventilla');
                              setWPin('');
                            }}
                            className="font-semibold text-[#7C2D50] hover:underline"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleWorkerActive(w.id)}
                            className="text-zinc-600 hover:underline"
                          >
                            {w.activo ? 'Desactivar' : 'Activar'}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // ==============================================================
  // 6. LIMITES CRITICOS
  // ==============================================================
  if (mode === 'limites_config') {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveLimits(limDraft);
        }}
        className="rounded-xl border border-stone-200 bg-white p-5 space-y-5"
      >
        <div className="flex items-center justify-between pb-3 border-b border-stone-200">
          <div>
            <h3 className="text-base font-bold text-zinc-900">Límites críticos APPCC (PCC Frío y Pesadas)</h3>
            <p className="text-xs text-zinc-500">Define rangos térmicos válidos por patrón de equipo y tolerancia % en pesadas.</p>
          </div>
          <Sliders className="h-5 w-5 text-[#7C2D50]" />
        </div>

        <div className="space-y-2.5">
          {limDraft.temp.map((rule, idx) => (
            <div key={rule.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg border border-stone-200 p-3">
              <input
                type="text"
                value={rule.label}
                onChange={(e) =>
                  setLimDraft((p) => ({
                    ...p,
                    temp: p.temp.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r)),
                  }))
                }
                className="sm:col-span-4 h-9 rounded-lg border border-stone-300 px-2.5 text-sm font-medium"
              />
              <input
                type="text"
                value={rule.match}
                onChange={(e) =>
                  setLimDraft((p) => ({
                    ...p,
                    temp: p.temp.map((r, i) => (i === idx ? { ...r, match: e.target.value } : r)),
                  }))
                }
                className="sm:col-span-3 h-9 rounded-lg border border-stone-300 px-2.5 text-xs font-mono"
              />
              <div className="sm:col-span-2 flex items-center gap-1">
                <span className="text-xs text-zinc-500">Mín</span>
                <input
                  type="number"
                  step="0.5"
                  value={rule.min}
                  onChange={(e) =>
                    setLimDraft((p) => ({
                      ...p,
                      temp: p.temp.map((r, i) => (i === idx ? { ...r, min: Number(e.target.value) } : r)),
                    }))
                  }
                  className="w-full h-9 rounded-lg border border-stone-300 px-2 text-sm font-mono"
                />
              </div>
              <div className="sm:col-span-2 flex items-center gap-1">
                <span className="text-xs text-zinc-500">Máx</span>
                <input
                  type="number"
                  step="0.5"
                  value={rule.max}
                  onChange={(e) =>
                    setLimDraft((p) => ({
                      ...p,
                      temp: p.temp.map((r, i) => (i === idx ? { ...r, max: Number(e.target.value) } : r)),
                    }))
                  }
                  className="w-full h-9 rounded-lg border border-stone-300 px-2 text-sm font-mono"
                />
              </div>
              <label className="sm:col-span-1 flex items-center justify-end gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={rule.active}
                  onChange={(e) =>
                    setLimDraft((p) => ({
                      ...p,
                      temp: p.temp.map((r, i) => (i === idx ? { ...r, active: e.target.checked } : r)),
                    }))
                  }
                />
                Act.
              </label>
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-stone-200">
          <div className="flex items-center gap-3">
            <Scale className="h-4 w-4 text-zinc-500" />
            <span className="text-sm font-medium text-zinc-800">Tolerancia desvío pesadas (± %):</span>
            <input
              type="number"
              step="0.5"
              min="0.5"
              value={limDraft.pesadaPct}
              onChange={(e) => setLimDraft((p) => ({ ...p, pesadaPct: Number(e.target.value) }))}
              className="w-24 h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono"
            />
          </div>
          <button
            type="submit"
            disabled={!canManage}
            className="touch-press h-10 rounded-lg bg-[#7C2D50] px-6 text-sm font-semibold text-white disabled:opacity-45"
          >
            Guardar límites críticos
          </button>
        </div>
      </form>
    );
  }

  // ==============================================================
  // 7. REGLAS DE ALERTAS
  // ==============================================================
  if (mode === 'alertas_config') {
    const toggles: { key: keyof AlertConfig; label: string }[] = [
      { key: 'enabled', label: 'Motor de alertas automáticas APPCC activado' },
      { key: 'tempOutOfRange', label: 'PCC Frío: abrir NC si una temperatura supera el límite' },
      { key: 'limpiezaNoOk', label: 'PRP Limpieza: abrir NC ante resultado No conforme' },
      { key: 'recepcionNoConforme', label: 'PRP Recepción: abrir NC si fallan controles en muelle' },
      { key: 'pesadaDesvio', label: 'PCC Pesada: abrir NC si el desvío % supera la tolerancia' },
      { key: 'glutenNoOk', label: 'PCC Sin Gluten: abrir NC crítica ante riesgo de contaminación' },
      { key: 'caducidad', label: 'FEFO: alertar lotes caducados en barrido diario' },
      { key: 'proveedorCert', label: 'Proveedores: alertar certificados caducados o suspendidos' },
    ];

    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveAlertConfig(alertDraft);
        }}
        className="rounded-xl border border-stone-200 bg-white p-5 space-y-5"
      >
        <div className="flex items-center justify-between pb-3 border-b border-stone-200">
          <div>
            <h3 className="text-base font-bold text-zinc-900">Reglas automáticas de generación de alertas / NC</h3>
            <p className="text-xs text-zinc-500">Configura qué incumplimientos disparan una No Conformidad en cola.</p>
          </div>
          <BellRing className="h-5 w-5 text-[#7C2D50]" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {toggles.map((t) => (
            <label
              key={t.key}
              className="flex items-center gap-3 rounded-lg border border-stone-200 p-3 text-sm text-zinc-800 cursor-pointer hover:bg-stone-50"
            >
              <input
                type="checkbox"
                checked={Boolean(alertDraft[t.key])}
                onChange={(e) => setAlertDraft((p) => ({ ...p, [t.key]: e.target.checked }))}
                className="h-4 w-4 accent-[#7C2D50]"
              />
              <span>{t.label}</span>
            </label>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">Desvío pesada alerta (%)</label>
            <input
              type="number"
              step="0.5"
              value={alertDraft.pesadaDesvioPct}
              onChange={(e) => setAlertDraft((p) => ({ ...p, pesadaDesvioPct: Number(e.target.value) }))}
              className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">Días preaviso caducidad</label>
            <input
              type="number"
              min="1"
              value={alertDraft.caducidadWarnDays}
              onChange={(e) => setAlertDraft((p) => ({ ...p, caducidadWarnDays: Number(e.target.value) }))}
              className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">Responsable asignado por defecto</label>
            <input
              type="text"
              value={alertDraft.assignTo}
              onChange={(e) => setAlertDraft((p) => ({ ...p, assignTo: e.target.value }))}
              className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!canManage}
            className="touch-press h-10 rounded-lg bg-[#7C2D50] px-6 text-sm font-semibold text-white disabled:opacity-45"
          >
            Guardar reglas de alertas
          </button>
        </div>
      </form>
    );
  }

  // ==============================================================
  // 8. NUBE MULTI-DISPOSITIVO Y API ERP
  // ==============================================================
  if (mode === 'erp_config') {
    const appOrigin = typeof window !== 'undefined' ? window.location.origin : '';

    const copyText = async (tag: string, value: string) => {
      try {
        await navigator.clipboard.writeText(value);
        setCopiedTag(tag);
        setTimeout(() => setCopiedTag((prev) => (prev === tag ? '' : prev)), 2200);
        notify('Copiado al portapapeles');
      } catch {
        notify('No se pudo copiar automáticamente', 'warn');
      }
    };

    const handleInviteSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!cloudStatus.userUid) {
        notify('Conecta primero una cuenta Google administradora.', 'error');
        return;
      }
      try {
        await inviteTerminalEmailInFirestore(inviteEmail, inviteRole, cloudStatus.userUid);
        setInviteEmail('');
        notify('Correo autorizado para acceso en nube');
        await loadErpAndCloudMeta();
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error autorizando correo', 'error');
      }
    };

    const handleRevokeInvite = async (email: string) => {
      try {
        await revokeInviteInFirestore(email);
        notify(`Acceso revocado para ${email}`);
        await loadErpAndCloudMeta();
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error revocando correo', 'error');
      }
    };

    const handleClaimErpKey = async () => {
      setClaimingKey(true);
      setApiTestResult('');
      try {
        const token = await getFirebaseIdToken();
        if (!token) throw new Error('Conecta primero con tu cuenta Google de Calidad o Dirección.');
        const res = await fetch('/api/erp/v1/auth/claim-key', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        setClaimedApiKey(data.apiKey);
        setTestApiKeyInput(data.apiKey);
        notify('Nueva API Key de ERP generada');
        await loadErpAndCloudMeta();
      } catch (err) {
        notify(err instanceof Error ? err.message : 'No se pudo generar la API Key', 'error');
      } finally {
        setClaimingKey(false);
      }
    };

    const handleTestErpApi = async () => {
      const key = (testApiKeyInput || claimedApiKey).trim();
      if (!key) {
        setApiTestResult('Introduce o genera una API Key primero para probar.');
        return;
      }
      setApiTestResult('Consultando /api/erp/v1/stock…');
      try {
        const res = await fetch('/api/erp/v1/stock', {
          headers: { Authorization: `Bearer ${key}` },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        setApiTestResult(
          `OK · ${data.count ?? 0} productos en balance · Último espejo: ${data.updatedAt ? fmtDateTime(data.updatedAt) : 'pendiente'}`,
        );
      } catch (err) {
        setApiTestResult(err instanceof Error ? err.message : 'Error consultando API ERP');
      }
    };

    const handleTestOdoo = async () => {
      setTestingErp(true);
      setErpStatus('');
      try {
        const token = await getFirebaseIdToken();
        if (!token) {
          setErpStatus('Conecta primero una cuenta Google autorizada para verificar el puente Odoo.');
          return;
        }
        const res = await fetch('/api/odoo-proxy', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const info = await res.json();
        if (!res.ok) throw new Error('Proxy no disponible');
        if (!erpDraft.odooDb && !info.hasOdooUrl) {
          setErpStatus('Puente /api/odoo-proxy operativo. Falta configurar ODOO_URL o base de datos Odoo.');
          return;
        }
        const rpcHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
        if (erpDraft.proxyToken) rpcHeaders['x-appcc-proxy-token'] = erpDraft.proxyToken;
        rpcHeaders.Authorization = `Bearer ${token}`;
        if (erpDraft.baseUrl.startsWith('http')) rpcHeaders['x-odoo-target'] = erpDraft.baseUrl;

        const targetUrl = erpDraft.baseUrl.startsWith('/') ? erpDraft.baseUrl : '/api/odoo-proxy';
        const rpc = await fetch(targetUrl, {
          method: 'POST',
          headers: rpcHeaders,
          body: JSON.stringify({
            jsonrpc: '2.0',
            method: 'call',
            params: { service: 'common', method: 'version', args: [] },
            id: Date.now(),
          }),
        });
        const data = await rpc.json();
        if (!rpc.ok || data.error) {
          setErpStatus(`Respuesta puente: ${data.error?.message || data.error || `HTTP ${rpc.status}`}`);
        } else {
          setErpStatus(`Conectado a Odoo (${data.result?.server_version || 'JSON-RPC OK'})`);
        }
      } catch (err) {
        setErpStatus(err instanceof Error ? err.message : 'Error probando puente Odoo');
      } finally {
        setTestingErp(false);
      }
    };

    const handleSyncOdooBom = async () => {
      setSyncingBom(true);
      setErpStatus('');
      try {
        const token = await getFirebaseIdToken();
        if (!token) throw new Error('Conecta primero la cuenta Google para sincronizar con Odoo.');
        const res = await fetch('/api/erp/odoo/sync-bom', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            odooUrl: erpDraft.baseUrl.startsWith('http') ? erpDraft.baseUrl : '',
            odooDb: erpDraft.odooDb,
            odooUser: erpDraft.odooUser,
            odooPassword: erpDraft.odooPassword,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        const count = mergeOdooRecipes(Array.isArray(data.recipes) ? data.recipes : []);
        const updatedDraft = { ...erpDraft, lastSyncAt: new Date().toISOString() };
        setErpDraft(updatedDraft);
        saveErpConfig(updatedDraft);
        setErpStatus(`Importadas ${count} receta(s) BOM desde Odoo y sincronizadas con la nube.`);
        notify(`${count} receta(s) BOM importadas desde Odoo`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error importando BOM desde Odoo';
        setErpStatus(msg);
        notify(msg, 'error');
      } finally {
        setSyncingBom(false);
      }
    };

    const handleTestWebhook = async () => {
      setTestingWebhook(true);
      setWebhookStatus('');
      try {
        const token = await getFirebaseIdToken();
        if (!token) throw new Error('Conecta la cuenta Google para probar el envío de webhook.');
        const res = await fetch('/api/erp/webhook/dispatch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            event: 'appcc.test',
            webhookUrl: erpDraft.webhookUrl || '',
            data: {
              instalacion: 'Obrador Ventilla',
              origen: 'Prueba desde Nube y API ERP',
              registrosEnNube: db.records.length,
            },
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        setWebhookStatus(
          data.ok
            ? `Webhook entregado correctamente (HTTP ${data.status}).`
            : `El receptor respondió HTTP ${data.status}.`,
        );
      } catch (err) {
        setWebhookStatus(err instanceof Error ? err.message : 'Error enviando webhook de prueba');
      } finally {
        setTestingWebhook(false);
      }
    };

    const webhookEventOptions = [
      { id: 'ot_cierre', label: 'Cierre de orden de trabajo' },
      { id: 'recepcion', label: 'Recepción de materias primas' },
      { id: 'salidas', label: 'Salidas / expediciones' },
      { id: 'nc', label: 'No conformidades y alertas' },
    ];
    const currentWebhookEvents = erpDraft.webhookEvents || ['ot_cierre', 'recepcion', 'salidas', 'nc'];

    const sampleCurl = `curl -H "Authorization: Bearer ${claimedApiKey || '<TU_API_KEY_ERP>'}" "${appOrigin}/api/erp/v1/stock"`;

    return (
      <div className="space-y-6">
        {/* 1. Nube Firebase Multi-Dispositivo */}
        <div className="rounded-xl border border-stone-200 bg-white p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-stone-200">
            <div>
              <h3 className="text-base font-bold text-zinc-900">Nube en tiempo real (Terminales táctiles + PC)</h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                Sincronización instantánea entre los 2 terminales táctiles de obrador y el PC de oficina con cola offline automática.
              </p>
            </div>
            {cloudStatus.authorized ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                <Cloud className="h-4 w-4" />
                Conectado en tiempo real
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-zinc-700">
                <CloudOff className="h-4 w-4 text-zinc-400" />
                Modo local / pendiente de cuenta
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
              <div className="text-zinc-500">Cuenta Google</div>
              <div className="font-semibold text-zinc-900 mt-0.5 truncate">
                {cloudStatus.userEmail || 'Sin sesión Google'}
              </div>
            </div>
            <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
              <div className="text-zinc-500">Permiso nube</div>
              <div className="font-semibold text-zinc-900 mt-0.5 capitalize">
                {cloudStatus.memberRole || (cloudStatus.authorized ? 'autorizado' : '—')}
              </div>
            </div>
            <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
              <div className="text-zinc-500">Cola offline pendiente</div>
              <div className="font-mono font-semibold tabular-nums text-zinc-900 mt-0.5">
                {cloudStatus.pendingOutbox} registro(s)
              </div>
            </div>
            <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
              <div className="text-zinc-500">Última sincronización</div>
              <div className="font-mono tabular-nums text-zinc-900 mt-0.5">
                {cloudStatus.lastSyncAt ? fmtDateTime(cloudStatus.lastSyncAt) : '—'}
              </div>
            </div>
          </div>

          {cloudStatus.lastError && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              {cloudStatus.lastError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            {!cloudStatus.userEmail ? (
              <button
                type="button"
                disabled={cloudBusy}
                onClick={async () => {
                  setCloudBusy(true);
                  try {
                    await signInCloud();
                  } catch {
                    // handled
                  } finally {
                    setCloudBusy(false);
                  }
                }}
                className="touch-press min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#7C2D50] px-4 text-xs font-semibold text-white hover:bg-[#642340]"
              >
                <Cloud className="h-4 w-4" />
                <span>Conectar con Google</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void signOutCloud()}
                className="touch-press min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 text-xs font-semibold text-zinc-800 hover:bg-stone-50"
              >
                <CloudOff className="h-4 w-4" />
                <span>Desconectar cuenta Google</span>
              </button>
            )}

            {cloudStatus.authorized && cloudStatus.pendingOutbox > 0 && (
              <button
                type="button"
                onClick={() => void flushCloudOutbox()}
                className="touch-press min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                <Upload className="h-4 w-4" />
                <span>Subir {cloudStatus.pendingOutbox} pendientes</span>
              </button>
            )}
          </div>

          {cloudStatus.authorized && (
            <div className="pt-4 border-t border-stone-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-zinc-900">Correos Google autorizados para otros terminales</h4>
                  <p className="text-xs text-zinc-500">
                    Si el 2º terminal táctil o el PC usa otra cuenta Google distinta, añádela aquí para darle acceso automático.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadErpAndCloudMeta()}
                  className="touch-compact h-9 rounded-lg border border-stone-200 px-3 text-xs font-medium text-zinc-700 hover:bg-stone-50"
                >
                  Actualizar
                </button>
              </div>

              <form onSubmit={handleInviteSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="terminal2@laoriental.es"
                  className="sm:col-span-6 h-11 rounded-xl border border-stone-300 px-3 text-sm"
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as ObradorInvite['role'])}
                  className="sm:col-span-3 h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm"
                >
                  <option value="produccion">Producción</option>
                  <option value="logistica">Logística</option>
                  <option value="calidad">Resp. Calidad</option>
                  <option value="admin">Dirección / Admin</option>
                  <option value="limpieza">Limpieza</option>
                  <option value="tiendas">Tiendas</option>
                  <option value="inspector">Inspector</option>
                </select>
                <button
                  type="submit"
                  className="sm:col-span-3 touch-press h-11 rounded-xl bg-[#7C2D50] px-4 text-xs font-semibold text-white hover:bg-[#642340] inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="h-4 w-4" />
                  <span>Autorizar correo</span>
                </button>
              </form>

              {invitesLoading ? (
                <p className="text-xs text-zinc-500">Cargando lista de terminales invitados…</p>
              ) : invites.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  Sin invitaciones adicionales. Cualquier dispositivo conectado con la cuenta administradora principal comparte los datos al instante.
                </p>
              ) : (
                <div className="divide-y divide-stone-200 rounded-xl border border-stone-200">
                  {invites.map((inv) => (
                    <div key={inv.email} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-zinc-900 truncate">{inv.email}</div>
                        <div className="text-zinc-500 capitalize">Rol asignado: {inv.role}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRevokeInvite(inv.email)}
                        className="touch-compact h-9 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        Revocar
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 2. API REST Bidireccional para ERP */}
        <div className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-stone-200">
            <div>
              <h3 className="text-base font-bold text-zinc-900">API REST bidireccional para ERP (`/api/erp/v1/*`)</h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                Permite a cualquier ERP consultar stock, producción, lotes y calidad, o enviar órdenes de trabajo, recetas y recepciones al obrador.
              </p>
            </div>
            <KeyRound className="h-5 w-5 text-[#7C2D50]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
              <div className="text-zinc-500">Clave API ERP</div>
              <div className="font-mono font-semibold text-zinc-900 mt-0.5">
                {apiStatus?.keyConfigured
                  ? `${apiStatus.keyPrefix || 'Configurada'} (${apiStatus.keySource === 'env' ? 'entorno' : 'servidor'})`
                  : 'Pendiente de generar'}
              </div>
            </div>
            <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
              <div className="text-zinc-500">Registros en espejo ERP</div>
              <div className="font-mono font-semibold tabular-nums text-zinc-900 mt-0.5">
                {apiStatus?.mirrorRecordsCount ?? 0} ({apiStatus?.mirrorUpdatedAt ? fmtDateTime(apiStatus.mirrorUpdatedAt) : 'sin sincronizar'})
              </div>
            </div>
            <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
              <div className="text-zinc-500">Cola entrante desde ERP</div>
              <div className="font-mono font-semibold tabular-nums text-zinc-900 mt-0.5">
                {apiStatus?.pendingInboxCount ?? 0} pendiente(s)
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={claimingKey || !cloudStatus.authorized || apiStatus?.keySource === 'env'}
              onClick={handleClaimErpKey}
              className="touch-press min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#7C2D50] px-4 text-xs font-semibold text-white hover:bg-[#642340] disabled:opacity-45"
            >
              <KeyRound className="h-4 w-4" />
              <span>{claimingKey ? 'Generando…' : apiStatus?.keyConfigured ? 'Rotar API Key ERP' : 'Generar API Key ERP'}</span>
            </button>
            <button
              type="button"
              onClick={() => void copyText('origin', `${appOrigin}/api/erp/v1`)}
              className="touch-press min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 text-xs font-semibold text-zinc-800 hover:bg-stone-50"
            >
              {copiedTag === 'origin' ? <Check className="h-4 w-4 text-emerald-700" /> : <Copy className="h-4 w-4" />}
              <span>Copiar URL base API</span>
            </button>
            {!cloudStatus.authorized && (
              <span className="text-xs text-zinc-500">Conecta la cuenta Google arriba para generar o rotar claves.</span>
            )}
          </div>

          {claimedApiKey && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-950">
                  Nueva API Key generada (guárdala ahora; el servidor solo conserva su resumen cifrado):
                </span>
                <button
                  type="button"
                  onClick={() => void copyText('apikey', claimedApiKey)}
                  className="touch-compact h-8 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800 inline-flex items-center gap-1.5"
                >
                  {copiedTag === 'apikey' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>Copiar clave</span>
                </button>
              </div>
              <code className="block break-all rounded-lg bg-white px-3 py-2 font-mono text-xs text-zinc-900 border border-emerald-200">
                {claimedApiKey}
              </code>
            </div>
          )}

          <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-800">Endpoints disponibles (`Authorization: Bearer &lt;API_KEY&gt;`)</span>
              <button
                type="button"
                onClick={() => void copyText('curl', sampleCurl)}
                className="text-xs font-semibold text-[#7C2D50] hover:underline inline-flex items-center gap-1"
              >
                {copiedTag === 'curl' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>Copiar ejemplo curl</span>
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-xs font-mono">
              {[
                ['GET /api/erp/v1/stock', 'Balance stock MP/PT'],
                ['GET /api/erp/v1/produccion', 'OT, amasados y pesadas'],
                ['GET /api/erp/v1/lotes/:lote', 'Trazabilidad completa de lote'],
                ['GET /api/erp/v1/calidad', 'Frío, limpieza, gluten y NC'],
                ['POST /api/erp/v1/ordenes', 'Crear orden de trabajo en obrador'],
                ['POST /api/erp/v1/recetas', 'Enviar ficha técnica / BOM'],
                ['POST /api/erp/v1/recepciones', 'Registrar albarán y lote entrada'],
              ].map(([ep, desc]) => (
                <div key={ep} className="flex items-center justify-between gap-2 rounded-lg bg-white border border-stone-200 px-2.5 py-1.5">
                  <span className="text-zinc-900 truncate">{ep}</span>
                  <span className="font-sans text-[11px] text-zinc-500 shrink-0">{desc}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
            <input
              type="password"
              value={testApiKeyInput}
              onChange={(e) => setTestApiKeyInput(e.target.value)}
              placeholder="Pega tu API Key ERP para probar GET /api/erp/v1/stock"
              className="flex-1 h-11 rounded-xl border border-stone-300 px-3 text-xs font-mono"
            />
            <button
              type="button"
              onClick={() => void handleTestErpApi()}
              className="touch-press h-11 rounded-xl border border-stone-300 bg-white px-4 text-xs font-semibold text-zinc-800 hover:bg-stone-50 whitespace-nowrap"
            >
              Probar endpoint stock
            </button>
          </div>
          {apiTestResult && <p className="text-xs text-zinc-700">{apiTestResult}</p>}
        </div>

        {/* 3. Formulario Odoo ERP, Webhook saliente y Supabase */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveErpConfig(erpDraft);
          }}
          className="space-y-6"
        >
          <div className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-bold text-zinc-900">Puente Odoo ERP y sincronización BOM</h3>
                <p className="text-xs text-zinc-500">
                  Conecta listas de materiales (BOM) de Odoo vía JSON-RPC usando el proxy seguro `/api/odoo-proxy`.
                </p>
              </div>
              <ServerCog className="h-5 w-5 text-[#7C2D50]" />
            </div>

            <label className="flex items-center gap-2.5 text-sm font-medium text-zinc-800">
              <input
                type="checkbox"
                checked={erpDraft.enabled}
                onChange={(e) => setErpDraft((p) => ({ ...p, enabled: e.target.checked }))}
                className="h-4 w-4 accent-[#7C2D50]"
              />
              Activar integración con Odoo ERP
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">URL pública Odoo o proxy (`/api/odoo-proxy`)</label>
                <input
                  type="text"
                  value={erpDraft.baseUrl}
                  onChange={(e) => setErpDraft((p) => ({ ...p, baseUrl: e.target.value }))}
                  placeholder="https://erp.tuempresa.com o /api/odoo-proxy"
                  className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Base de datos Odoo</label>
                <input
                  type="text"
                  value={erpDraft.odooDb}
                  onChange={(e) => setErpDraft((p) => ({ ...p, odooDb: e.target.value }))}
                  placeholder="la_oriental_prod"
                  className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Usuario Odoo</label>
                <input
                  type="text"
                  value={erpDraft.odooUser}
                  onChange={(e) => setErpDraft((p) => ({ ...p, odooUser: e.target.value }))}
                  className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Contraseña o API Key Odoo</label>
                <input
                  type="password"
                  value={erpDraft.odooPassword}
                  onChange={(e) => setErpDraft((p) => ({ ...p, odooPassword: e.target.value }))}
                  className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Token proxy servidor (opcional)</label>
                <input
                  type="password"
                  value={erpDraft.proxyToken}
                  onChange={(e) => setErpDraft((p) => ({ ...p, proxyToken: e.target.value }))}
                  className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={testingErp}
                onClick={handleTestOdoo}
                className="touch-press h-11 inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 text-xs font-semibold text-zinc-800 hover:bg-stone-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${testingErp ? 'animate-spin' : ''}`} />
                <span>Probar puente Odoo</span>
              </button>
              <button
                type="button"
                disabled={syncingBom}
                onClick={handleSyncOdooBom}
                className="touch-press h-11 inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
              >
                <Download className={`h-3.5 w-3.5 ${syncingBom ? 'animate-pulse' : ''}`} />
                <span>{syncingBom ? 'Importando BOM…' : 'Importar recetas BOM desde Odoo'}</span>
              </button>
              {erpStatus && <span className="text-xs text-zinc-700">{erpStatus}</span>}
            </div>
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div>
                <h4 className="text-sm font-bold text-zinc-900">Webhook saliente automático (Obrador -&gt; ERP)</h4>
                <p className="text-xs text-zinc-500">
                  Envía un JSON firmado por HMAC-SHA256 cada vez que se registra un evento crítico en producción o calidad.
                </p>
              </div>
              <Webhook className="h-4 w-4 text-[#7C2D50]" />
            </div>

            <label className="flex items-center gap-2.5 text-sm font-medium text-zinc-800">
              <input
                type="checkbox"
                checked={Boolean(erpDraft.webhookEnabled)}
                onChange={(e) => setErpDraft((p) => ({ ...p, webhookEnabled: e.target.checked }))}
                className="h-4 w-4 accent-[#7C2D50]"
              />
              Activar envío automático de eventos al ERP externo
            </label>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">URL receptora del webhook ERP (HTTPS)</label>
              <input
                type="url"
                value={erpDraft.webhookUrl || ''}
                onChange={(e) => setErpDraft((p) => ({ ...p, webhookUrl: e.target.value }))}
                placeholder="https://erp.tuempresa.com/webhooks/appcc"
                className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm font-mono"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {webhookEventOptions.map((ev) => {
                const checked = currentWebhookEvents.includes(ev.id);
                return (
                  <label
                    key={ev.id}
                    className="flex items-center gap-2.5 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 text-xs font-medium text-zinc-800"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? Array.from(new Set([...currentWebhookEvents, ev.id]))
                          : currentWebhookEvents.filter((x) => x !== ev.id);
                        setErpDraft((p) => ({ ...p, webhookEvents: next }));
                      }}
                      className="h-4 w-4 accent-[#7C2D50]"
                    />
                    <span>{ev.label}</span>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={testingWebhook}
                onClick={handleTestWebhook}
                className="touch-press h-11 inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 text-xs font-semibold text-zinc-800 hover:bg-stone-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{testingWebhook ? 'Enviando…' : 'Probar webhook'}</span>
              </button>
              {webhookStatus && <span className="text-xs text-zinc-700">{webhookStatus}</span>}
            </div>
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div>
                <h4 className="text-sm font-bold text-zinc-900">Réplica opcional en Supabase</h4>
                <p className="text-xs text-zinc-500">Envía cada nuevo registro APPCC a tu tabla `registros` adicionalmente a Firebase.</p>
              </div>
              <Settings2 className="h-4 w-4 text-zinc-500" />
            </div>

            <label className="flex items-center gap-2.5 text-sm font-medium text-zinc-800">
              <input
                type="checkbox"
                checked={erpDraft.supabaseSyncEnabled}
                onChange={(e) => setErpDraft((p) => ({ ...p, supabaseSyncEnabled: e.target.checked }))}
                className="h-4 w-4 accent-[#7C2D50]"
              />
              Activar envío a Supabase REST
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Supabase URL</label>
                <input
                  type="url"
                  value={erpDraft.supabaseUrl}
                  onChange={(e) => setErpDraft((p) => ({ ...p, supabaseUrl: e.target.value }))}
                  className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">Supabase Anon Key</label>
                <input
                  type="password"
                  value={erpDraft.supabaseAnonKey}
                  onChange={(e) => setErpDraft((p) => ({ ...p, supabaseAnonKey: e.target.value }))}
                  placeholder="eyJ..."
                  className="w-full h-11 rounded-xl border border-stone-300 px-3 text-sm font-mono"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!canManage}
                className="touch-press h-11 rounded-xl bg-[#7C2D50] px-6 text-sm font-semibold text-white hover:bg-[#642340] disabled:opacity-45"
              >
                Guardar configuración ERP y webhooks
              </button>
            </div>
          </div>
        </form>
      </div>
    );
  }

  // ==============================================================
  // 9. AUDIT LOG
  // ==============================================================
  if (mode === 'audit_log') {
    const logs = db.records.filter((r) => r.type === 'audit_log').slice(0, 100);
    return (
      <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-zinc-900">Registro de auditoría y accesos</h3>
            <p className="text-xs text-zinc-500">Trazado cronológico de inicios de sesión y eventos de seguridad.</p>
          </div>
          <History className="h-5 w-5 text-[#7C2D50]" />
        </div>
        <div className="md:hidden divide-y divide-stone-200">
          {logs.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-zinc-500">Sin eventos registrados todavía.</div>
          ) : (
            logs.map((l) => (
              <div key={l.id} className="p-4 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2 text-zinc-500 font-mono tabular-nums">
                  <span>{fmtDateTime(l.ts)}</span>
                  <span>{l.instalacionName || '—'}</span>
                </div>
                <div className="font-semibold text-zinc-900">{l.registradoPor}</div>
                <div className="text-zinc-700">{String(l.detalle || l.evento || '—')}</div>
              </div>
            ))
          )}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-stone-50 font-semibold text-zinc-500 border-b border-stone-200">
              <tr>
                <th className="px-4 py-2.5">Fecha / hora</th>
                <th className="px-4 py-2.5">Usuario</th>
                <th className="px-4 py-2.5">Sede</th>
                <th className="px-4 py-2.5">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-sm text-zinc-500">
                    Sin eventos registrados todavía.
                  </td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2 font-mono tabular-nums text-zinc-600">{fmtDateTime(l.ts)}</td>
                    <td className="px-4 py-2 font-medium text-zinc-900">{l.registradoPor}</td>
                    <td className="px-4 py-2 text-zinc-600">{l.instalacionName || '—'}</td>
                    <td className="px-4 py-2 text-zinc-700">{String(l.detalle || l.evento || '—')}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ==============================================================
  // 10. BACKUP LOCAL
  // ==============================================================
  if (mode === 'backup_local') {
    const handleExportJson = () => {
      const sanitizedBackup = sanitizeDatabaseForBackupExport(db);
      downloadTextFile(
        `appcc_ventilla_backup_${todayStr()}.json`,
        JSON.stringify(sanitizedBackup, null, 2),
        'application/json;charset=utf-8',
      );
      notify('Copia de seguridad JSON descargada (sin credenciales ni PINs en claro)');
    };

    const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as AppccDatabaseState;
        if (!parsed || !Array.isArray(parsed.instalaciones) || !Array.isArray(parsed.records)) {
          throw new Error('Archivo de copia de seguridad no válido.');
        }
        restoreBackup(parsed);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error leyendo archivo JSON', 'error');
      } finally {
        e.target.value = '';
      }
    };

    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-stone-200">
            <div>
              <h3 className="text-base font-bold text-zinc-900">Copia de seguridad local (JSON)</h3>
              <p className="text-xs text-zinc-500">
                Exporta catálogos, trabajadores (solo hash seguro), recetas y {db.records.length} registros. Las contraseñas ERP y PINs en claro se omiten por seguridad.
              </p>
            </div>
            <Database className="h-5 w-5 text-[#7C2D50]" />
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleExportJson}
              className="touch-press h-11 inline-flex items-center gap-2 rounded-xl bg-[#7C2D50] px-5 text-sm font-semibold text-white hover:bg-[#642340]"
            >
              <Download className="h-4 w-4" /> Descargar copia JSON
            </button>

            {canManage && (
              <>
                <label className="touch-press h-11 inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-5 text-sm font-semibold text-zinc-800 hover:bg-stone-50 cursor-pointer">
                  <Upload className="h-4 w-4" /> Restaurar desde JSON
                  <input type="file" accept="application/json,.json" onChange={handleImportFile} className="hidden" />
                </label>

                <button
                  type="button"
                  onClick={() => setConfirmClearModal(true)}
                  className="touch-press h-11 inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-5 text-sm font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-4 w-4" /> Limpiar registros operativos
                </button>
              </>
            )}
          </div>
        </div>

        {confirmClearModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
            <div className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-5 space-y-4">
              <h4 className="text-base font-bold text-zinc-900">¿Poner a cero los registros operativos?</h4>
              <p className="text-sm text-zinc-600">
                Se eliminarán los registros históricos (temperaturas, OTs, recepciones, stock y NC), conservando sedes, equipos, recetas y trabajadores.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClearModal(false)}
                  className="h-10 rounded-lg border border-stone-300 px-4 text-sm font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearOperationalRecords();
                    setConfirmClearModal(false);
                  }}
                  className="h-10 rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white"
                >
                  Confirmar limpieza
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==============================================================
  // 11. CHAT / AVISOS DEL EQUIPO
  // ==============================================================
  const notices = db.records.filter((r) => r.type === 'chat').slice(0, 50);

  return (
    <div className="space-y-6">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!chatMsg.trim()) return;
          await addRecord('chat', {
            fecha: todayStr(),
            msg: chatMsg.trim(),
          });
          setChatMsg('');
          notify('Aviso publicado en el tablón del turno');
        }}
        className="rounded-xl border border-stone-200 bg-white p-5 space-y-3"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-zinc-900">Tablón de avisos operativos</h3>
            <p className="text-xs text-zinc-500">Notas rápidas entre producción, logística, limpieza, tiendas y calidad.</p>
          </div>
          <MessageSquare className="h-5 w-5 text-[#7C2D50]" />
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            required
            value={chatMsg}
            onChange={(e) => setChatMsg(e.target.value)}
            placeholder="Escribe una consigna de turno, prioridad FEFO o aviso…"
            className="flex-1 h-11 rounded-lg border border-stone-300 px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
          />
          <button type="submit" className="h-11 rounded-lg bg-[#7C2D50] px-6 text-sm font-semibold text-white">
            Publicar aviso
          </button>
        </div>
      </form>

      <div className="space-y-3">
        {notices.length === 0 ? (
          <div className="rounded-xl border border-stone-200 bg-white p-8 text-center text-sm text-zinc-500">
            No hay avisos publicados todavía.
          </div>
        ) : (
          notices.map((n) => (
            <div key={n.id} className="rounded-xl border border-stone-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs text-zinc-500 mb-1">
                <span className="font-semibold text-zinc-900">{n.registradoPor}</span>
                <span className="font-mono tabular-nums">
                  {n.fecha} {n.hora || ''} · {n.instalacionName || 'Obrador Ventilla'}
                </span>
              </div>
              <p className="text-sm text-zinc-800">{String(n.msg || '')}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
