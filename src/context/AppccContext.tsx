import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertConfig,
  AppccDatabaseState,
  AppccRecord,
  CleaningFrequency,
  CloudSyncStatus,
  EquipoFrio,
  ErpConfig,
  Instalacion,
  LimitsConfig,
  ModuleId,
  PinVaultMap,
  Receta,
  RecordType,
  RoleId,
  SessionState,
  Worker,
} from '../types/appcc';
import { DEPT_SEEDS } from '../data/seed';
import {
  buildAutoNcForRecord,
  buildStockMovementsForRecord,
  hashPin,
  isTrivialPin,
  makeSiglas,
  nowTimeStr,
  RolePolicy,
  todayStr,
  uid,
  verifyPinHash,
  verifyWorkerPin,
} from '../services/domain';
import {
  loadInitialDatabase,
  loadSavedSession,
  pushRecordToSupabaseOptional,
  sanitizeDatabaseForLocalStorage,
  saveDatabase,
  saveEncryptedCalidadVault,
  saveSession,
  unlockEncryptedCalidadVault,
} from '../services/storage';
import { BOOTSTRAP_ADMIN_EMAIL } from '../services/firebaseClient';
import {
  deleteRecetaFromFirestore,
  ensureObradorAccessAndSeed,
  sanitizeErpConfigForCloud,
  savePinToCalidadVaultFirestore,
  saveRecetaToFirestore,
  saveSettingToFirestore,
  saveWorkerToFirestore,
  signInWithGoogleCloud,
  signOutFirebaseCloud,
  subscribeCalidadPinVault,
  subscribeFirebaseAuth,
  subscribeObradorRecetas,
  subscribeObradorRecords,
  subscribeObradorSettings,
  subscribeObradorWorkers,
  updateRecordInFirestore,
  upsertRecordsToFirestore,
} from '../services/firestoreSync';

const OUTBOX_STORAGE_KEY = 'appcc_fs_outbox_v1';
const PIN_MAX_FAILS = 5;
const PIN_LOCKOUT_MS = 30_000;

export interface ToastItem {
  id: string;
  message: string;
  variant: 'ok' | 'error' | 'warn';
}

interface AddRecordOptions {
  signOffOperario?: string;
  signOffPin?: string;
  skipAutoStock?: boolean;
}

interface ErpInboxCommand {
  id: string;
  kind: 'orden_trabajo' | 'receta' | 'recepcion';
  createdAt: string;
  source: string;
  payload: Record<string, unknown>;
}

interface AppccContextValue {
  ready: boolean;
  db: AppccDatabaseState;
  session: SessionState | null;
  activeMod: ModuleId;
  setActiveMod: (mod: ModuleId) => void;
  toasts: ToastItem[];
  notify: (message: string, variant?: ToastItem['variant']) => void;
  dismissToast: (id: string) => void;
  pinVault: PinVaultMap;
  unlockPinVaultWithPin: (pin: string) => Promise<boolean>;
  loginWithPin: (deptId: RoleId, pin: string, instalacionId: string) => Promise<void>;
  loginCalidadFromAuthorizedCloud: (instalacionId: string) => Promise<void>;
  logout: () => void;
  switchSessionInstalacion: (instalacionId: string) => void;
  addRecord: (type: RecordType, payload: Record<string, unknown>, opts?: AddRecordOptions) => Promise<AppccRecord>;
  updateRecord: (id: string, patch: Partial<AppccRecord>) => Promise<void>;
  verifyRecordCalidad: (recordId: string, nombre: string, pin: string, note: string) => Promise<void>;
  amendRecord: (recordId: string, changes: Record<string, unknown>, motivo: string) => Promise<void>;
  saveInstalacion: (inst: Partial<Instalacion> & { name: string }) => void;
  deleteInstalacion: (id: string) => void;
  saveEquipo: (eq: Partial<EquipoFrio> & { name: string; instalacionId: string; tipo: string }) => void;
  deleteEquipo: (id: string) => void;
  saveZonasForInstalacion: (instalacionId: string, zonas: string[]) => void;
  saveZonasSchedule: (instalacionId: string, schedules: Record<string, CleaningFrequency>) => void;
  saveWorker: (w: Partial<Worker> & { nombre: string; deptos: RoleId[]; newPin?: string }) => Promise<void>;
  toggleWorkerActive: (id: string) => void;
  saveReceta: (rec: Partial<Receta> & { producto: string; ingredientes: Receta['ingredientes'] }) => void;
  deleteReceta: (id: string) => void;
  mergeOdooRecipes: (items: Receta[]) => number;
  importRecipesCsv: (items: Receta[]) => number;
  saveLimits: (limits: LimitsConfig) => void;
  saveAlertConfig: (cfg: AlertConfig) => void;
  saveErpConfig: (cfg: ErpConfig) => void;
  restoreBackup: (backup: AppccDatabaseState) => void;
  clearOperationalRecords: () => void;
  runDailyAlertCheck: () => number;
  prefillTrazabilidad: { producto: string; kgMasa: number } | null;
  setPrefillTrazabilidad: (val: { producto: string; kgMasa: number } | null) => void;
  deviceMode: 'auto' | 'touch' | 'desktop';
  setDeviceMode: (mode: 'auto' | 'touch' | 'desktop') => void;
  touchMode: boolean;
  kioskLockMinutes: 0 | 5 | 10 | 15;
  setKioskLockMinutes: (mins: 0 | 5 | 10 | 15) => void;
  cloudStatus: CloudSyncStatus;
  isCloudCalidadAuthorized: boolean;
  signInCloud: () => Promise<void>;
  signOutCloud: () => Promise<void>;
  flushCloudOutbox: () => Promise<void>;
  getFirebaseIdToken: () => Promise<string | null>;
}

const AppccContext = createContext<AppccContextValue | null>(null);

function loadOutbox(): AppccRecord[] {
  try {
    const raw = localStorage.getItem(OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AppccRecord[]) : [];
  } catch {
    return [];
  }
}

function saveOutbox(items: AppccRecord[]): void {
  try {
    localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(items.slice(0, 200)));
  } catch {
    // ignore
  }
}

export const AppccProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [db, setDb] = useState<AppccDatabaseState>({
    instalaciones: [],
    equipos: [],
    zonasByInst: {},
    zonasScheduleByInst: {},
    workers: [],
    recetas: [],
    limits: { temp: [], pesadaPct: 2.5 },
    alertConfig: {
      enabled: true,
      tempOutOfRange: true,
      limpiezaNoOk: true,
      recepcionNoConforme: true,
      pesadaDesvio: true,
      pesadaDesvioPct: 2.5,
      glutenNoOk: true,
      stockMin: true,
      stockSeg: true,
      caducidad: true,
      caducidadWarnDays: 7,
      proveedorCert: true,
      assignTo: 'Elena Torres',
    },
    erpConfig: {
      provider: 'odoo',
      enabled: false,
      baseUrl: '/api/odoo-proxy',
      proxyToken: '',
      odooDb: '',
      odooUser: '',
      odooPassword: '',
      cloudMode: 'firestore_live',
      webhookEnabled: false,
      webhookUrl: '',
      webhookEvents: ['ot_cierre', 'recepcion', 'salidas', 'nc'],
      supabaseSyncEnabled: false,
      supabaseUrl: '',
      supabaseAnonKey: '',
    },
    records: [],
  });
  const dbRef = useRef<AppccDatabaseState>(db);
  dbRef.current = db;

  const [session, setSession] = useState<SessionState | null>(null);
  const [activeMod, setActiveMod] = useState<ModuleId>('dashboard');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [prefillTrazabilidad, setPrefillTrazabilidad] = useState<{ producto: string; kgMasa: number } | null>(null);

  // Strictly Calidad-only in-memory PIN vault (never written in plaintext to localStorage/backups)
  const [pinVault, setPinVault] = useState<PinVaultMap>({});
  const pinVaultRef = useRef<PinVaultMap>({});
  pinVaultRef.current = pinVault;
  const activeCalidadPinRef = useRef<string | null>(null);

  // Brute-force PIN lockout state per bucket key
  const pinFailuresRef = useRef<Map<string, { count: number; lockedUntil: number }>>(new Map());

  // Firebase Auth & Real-time Cloud Sync state
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const cloudUserRef = useRef<User | null>(null);
  cloudUserRef.current = cloudUser;

  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus>({
    authReady: false,
    connected: false,
    authorized: false,
    userEmail: null,
    userUid: null,
    memberRole: null,
    mode: 'offline_local',
    pendingOutbox: loadOutbox().length,
    lastSyncAt: null,
    lastError: null,
  });
  const cloudAuthorizedRef = useRef(false);
  cloudAuthorizedRef.current = cloudStatus.authorized;

  const isCloudCalidadAuthorized = Boolean(
    cloudStatus.authorized &&
      (cloudStatus.memberRole === 'calidad' ||
        cloudStatus.userEmail?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()),
  );

  const [deviceMode, setDeviceModeState] = useState<'auto' | 'touch' | 'desktop'>(() => {
    try {
      const saved = localStorage.getItem('appcc_device_mode_v1');
      if (saved === 'touch' || saved === 'desktop' || saved === 'auto') return saved;
    } catch {
      // ignore
    }
    return 'auto';
  });
  const [systemCoarse, setSystemCoarse] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia?.('(pointer: coarse)').matches || (navigator.maxTouchPoints ?? 0) > 0;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(pointer: coarse)');
    const onChange = () => setSystemCoarse(mq.matches || (navigator.maxTouchPoints ?? 0) > 0);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const touchMode = deviceMode === 'touch' ? true : deviceMode === 'desktop' ? false : systemCoarse;

  const setDeviceMode = useCallback((mode: 'auto' | 'touch' | 'desktop') => {
    setDeviceModeState(mode);
    try {
      localStorage.setItem('appcc_device_mode_v1', mode);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.touch = touchMode ? 'true' : 'false';
    }
  }, [touchMode]);

  const [kioskLockMinutes, setKioskLockMinutesState] = useState<0 | 5 | 10 | 15>(() => {
    try {
      const raw = Number(localStorage.getItem('appcc_kiosk_lock_min_v1'));
      if (raw === 0 || raw === 5 || raw === 10 || raw === 15) return raw;
    } catch {
      // ignore
    }
    return 10;
  });

  const setKioskLockMinutes = useCallback((mins: 0 | 5 | 10 | 15) => {
    setKioskLockMinutesState(mins);
    try {
      localStorage.setItem('appcc_kiosk_lock_min_v1', String(mins));
    } catch {
      // ignore
    }
  }, []);

  const notify = useCallback((message: string, variant: ToastItem['variant'] = 'ok') => {
    const id = uid();
    setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const persistDb = useCallback((updater: (prev: AppccDatabaseState) => AppccDatabaseState) => {
    setDb((prev) => {
      const next = updater(prev);
      saveDatabase(next);
      return next;
    });
  }, []);

  const assertPinNotLocked = useCallback((bucketKey: string) => {
    const entry = pinFailuresRef.current.get(bucketKey);
    if (!entry) return;
    const now = Date.now();
    if (entry.lockedUntil > now) {
      const secs = Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000));
      throw new Error(`Demasiados intentos fallidos de PIN. Espera ${secs} s antes de reintentar.`);
    }
    if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
      pinFailuresRef.current.delete(bucketKey);
    }
  }, []);

  const registerPinFailure = useCallback((bucketKey: string) => {
    const prev = pinFailuresRef.current.get(bucketKey) || { count: 0, lockedUntil: 0 };
    const nextCount = prev.count + 1;
    const lockedUntil = nextCount >= PIN_MAX_FAILS ? Date.now() + PIN_LOCKOUT_MS : 0;
    pinFailuresRef.current.set(bucketKey, { count: nextCount, lockedUntil });
    if (lockedUntil > 0) {
      const secs = Math.ceil(PIN_LOCKOUT_MS / 1000);
      throw new Error(`Demasiados intentos fallidos de PIN. Acceso bloqueado durante ${secs} s.`);
    }
  }, []);

  const clearPinFailures = useCallback((bucketKey: string) => {
    pinFailuresRef.current.delete(bucketKey);
  }, []);

  // Load initial local database & saved session
  useEffect(() => {
    let mounted = true;
    loadInitialDatabase().then((loaded) => {
      if (!mounted) return;
      setDb(loaded);
      const saved = loadSavedSession();
      if (saved) {
        setSession(saved);
        setActiveMod(saved.mods[0] || 'dashboard');
      }
      setReady(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Wipe PIN vault whenever active session is not resp_calidad
  useEffect(() => {
    if (!session || session.id !== 'resp_calidad') {
      setPinVault({});
      activeCalidadPinRef.current = null;
    }
  }, [session]);

  // Subscribe to Firebase Auth state
  useEffect(() => {
    const unsub = subscribeFirebaseAuth((user) => {
      setCloudUser(user);
      if (!user) {
        setCloudStatus((prev) => ({
          ...prev,
          authReady: true,
          connected: false,
          authorized: false,
          userEmail: null,
          userUid: null,
          memberRole: null,
          mode: 'offline_local',
          lastError: null,
        }));
      } else {
        setCloudStatus((prev) => ({
          ...prev,
          authReady: true,
          userEmail: user.email,
          userUid: user.uid,
          lastError: null,
        }));
      }
    });
    return unsub;
  }, []);

  const pushOrQueueRecords = useCallback(async (recs: AppccRecord[]) => {
    if (!recs.length) return;
    const u = cloudUserRef.current;
    if (!u || !cloudAuthorizedRef.current) {
      const nextBox = [...recs, ...loadOutbox()];
      saveOutbox(nextBox);
      setCloudStatus((prev) => ({ ...prev, pendingOutbox: nextBox.length }));
      return;
    }
    try {
      await upsertRecordsToFirestore(recs, u.uid);
      setCloudStatus((prev) => ({
        ...prev,
        connected: true,
        lastSyncAt: new Date().toISOString(),
        lastError: null,
      }));
    } catch (err) {
      const nextBox = [...recs, ...loadOutbox()];
      saveOutbox(nextBox);
      setCloudStatus((prev) => ({
        ...prev,
        pendingOutbox: nextBox.length,
        lastError: err instanceof Error ? err.message : 'Error sincronizando registro',
      }));
    }
  }, []);

  const flushCloudOutbox = useCallback(async () => {
    const u = cloudUserRef.current;
    if (!u || !cloudAuthorizedRef.current) return;
    const pending = loadOutbox();
    if (!pending.length) return;
    try {
      await upsertRecordsToFirestore(pending, u.uid);
      saveOutbox([]);
      setCloudStatus((prev) => ({
        ...prev,
        pendingOutbox: 0,
        lastSyncAt: new Date().toISOString(),
        lastError: null,
      }));
      notify(`${pending.length} registro(s) pendientes subidos a la nube`);
    } catch (err) {
      setCloudStatus((prev) => ({
        ...prev,
        lastError: err instanceof Error ? err.message : 'Error reintentando cola nube',
      }));
    }
  }, [notify]);

  const dispatchWebhookIfConfigured = useCallback(async (rec: AppccRecord) => {
    const cfg = dbRef.current.erpConfig;
    const u = cloudUserRef.current;
    if (!cfg.webhookEnabled || !u) return;
    const allowed = cfg.webhookEvents || ['ot_cierre', 'recepcion', 'salidas', 'nc'];
    if (!allowed.includes(rec.type)) return;
    try {
      const token = await u.getIdToken();
      await fetch('/api/erp/webhook/dispatch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          event: `appcc.${rec.type}`,
          webhookUrl: cfg.webhookUrl || '',
          data: rec,
        }),
      });
    } catch {
      // non-blocking webhook dispatch
    }
  }, []);

  // Auth Readiness Gate -> Bootstrap/Verify Obrador & Attach Bounded Live Firestore Listeners
  const uidCloud = cloudUser?.uid || null;
  useEffect(() => {
    if (!ready || !cloudStatus.authReady || !uidCloud || !cloudUser) return;

    let cancelled = false;
    const unsubs: Array<() => void> = [];

    (async () => {
      try {
        const res = await ensureObradorAccessAndSeed(cloudUser, dbRef.current);
        if (cancelled) return;
        if (!res.authorized) {
          setCloudStatus((prev) => ({
            ...prev,
            connected: false,
            authorized: false,
            memberRole: null,
            mode: 'offline_local',
            lastError: res.reason || 'Cuenta sin permisos en el obrador',
          }));
          return;
        }

        if (res.seeded) {
          notify('Base inicial subida a la nube para todos los dispositivos');
        }

        setCloudStatus((prev) => ({
          ...prev,
          connected: true,
          authorized: true,
          memberRole: res.member?.role || 'admin',
          mode: 'firestore_live',
          lastSyncAt: new Date().toISOString(),
          lastError: null,
        }));

        const pending = loadOutbox();
        if (pending.length > 0) {
          upsertRecordsToFirestore(pending, cloudUser.uid)
            .then(() => {
              if (cancelled) return;
              saveOutbox([]);
              setCloudStatus((prev) => ({ ...prev, pendingOutbox: 0 }));
            })
            .catch(() => {});
        }

        const onSnapErr = (err: Error) => {
          if (cancelled) return;
          setCloudStatus((prev) => ({
            ...prev,
            lastError: err.message,
          }));
        };

        unsubs.push(
          subscribeObradorRecords((cloudRecs) => {
            if (cancelled) return;
            persistDb((prev) => {
              const cloudIds = new Set(cloudRecs.map((r) => r.id));
              const localExtra = prev.records.filter((r) => !cloudIds.has(r.id));
              const merged = [...cloudRecs, ...localExtra]
                .sort((a, b) => (b.ts || 0) - (a.ts || 0))
                .slice(0, 4000);
              return { ...prev, records: merged };
            });
            setCloudStatus((prev) => ({
              ...prev,
              connected: true,
              lastSyncAt: new Date().toISOString(),
            }));
          }, onSnapErr),
        );

        unsubs.push(
          subscribeObradorSettings((settings) => {
            if (cancelled) return;
            persistDb((prev) => ({
              ...prev,
              instalaciones: settings.instalaciones ?? prev.instalaciones,
              equipos: settings.equipos ?? prev.equipos,
              zonasByInst: settings.zonasByInst ?? prev.zonasByInst,
              zonasScheduleByInst: settings.zonasScheduleByInst ?? prev.zonasScheduleByInst,
              limits: settings.limits ?? prev.limits,
              alertConfig: settings.alertConfig ?? prev.alertConfig,
              erpConfig: settings.erpConfig
                ? { ...prev.erpConfig, ...settings.erpConfig }
                : prev.erpConfig,
            }));
          }, onSnapErr),
        );

        unsubs.push(
          subscribeObradorRecetas((cloudRecetas) => {
            if (cancelled || cloudRecetas.length === 0) return;
            persistDb((prev) => ({ ...prev, recetas: cloudRecetas }));
          }, onSnapErr),
        );

        unsubs.push(
          subscribeObradorWorkers((cloudWorkers) => {
            if (cancelled || cloudWorkers.length === 0) return;
            persistDb((prev) => ({ ...prev, workers: cloudWorkers }));
          }, onSnapErr),
        );
      } catch (err) {
        if (cancelled) return;
        setCloudStatus((prev) => ({
          ...prev,
          connected: false,
          authorized: false,
          mode: 'offline_local',
          lastError: err instanceof Error ? err.message : 'Error conectando nube Firestore',
        }));
      }
    })();

    return () => {
      cancelled = true;
      for (const u of unsubs) u();
    };
  }, [ready, cloudStatus.authReady, uidCloud, cloudUser, notify, persistDb]);

  // Strictly Calidad-only Firestore PIN Vault listener: active ONLY when BOTH cloud Calidad AND session === resp_calidad
  useEffect(() => {
    if (!isCloudCalidadAuthorized || session?.id !== 'resp_calidad') {
      return;
    }
    const unsub = subscribeCalidadPinVault(
      (cloudVault) => {
        setPinVault((prev) => ({ ...prev, ...cloudVault }));
      },
      () => {
        // ignore if permissions are strictly denied
      },
    );
    return unsub;
  }, [isCloudCalidadAuthorized, session?.id]);

  // Debounced Server Mirror Sync (Excludes audit_log & credentials)
  useEffect(() => {
    if (!cloudStatus.authorized || !cloudUser) return;
    const timer = setTimeout(async () => {
      try {
        const token = await cloudUser.getIdToken();
        await fetch('/api/cloud/mirror', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            instalaciones: db.instalaciones,
            recetas: db.recetas,
            records: db.records
              .filter((r) => r.type !== 'audit_log')
              .slice(0, 1200)
              .map((r) => {
                if (!('fotoData' in r)) return r;
                const copy = { ...r };
                delete copy.fotoData;
                return copy;
              }),
          }),
        });
      } catch {
        // silent background mirror failure
      }
    }, 1500);
    return () => clearTimeout(timer);
  }, [cloudStatus.authorized, cloudUser, db.instalaciones, db.recetas, db.records]);

  // ERP Inbound SSE Command Listener using short-lived single-use stream ticket (no JWT in URL)
  useEffect(() => {
    if (!cloudStatus.authorized || !cloudUser) return;
    let es: EventSource | null = null;
    let cancelled = false;

    const ingestCommands = async (cmds: ErpInboxCommand[], token: string) => {
      if (!cmds.length) return;
      const ackIds: string[] = [];
      const createdRecords: AppccRecord[] = [];

      for (const cmd of cmds) {
        if (cmd.kind === 'orden_trabajo') {
          const p = cmd.payload;
          const otRec: AppccRecord = {
            id: `ot_${cmd.id}`,
            type: 'ot',
            ts: Date.now(),
            fecha: String(p.fecha || todayStr()),
            hora: nowTimeStr(),
            instalacionId: String(p.instalacionId || 'inst_ventilla'),
            instalacionName: 'Obrador Ventilla',
            registradoPor: 'API ERP',
            producto: String(p.producto || ''),
            cantidad: Number(p.cantidad || 1),
            ud: String(p.ud || 'ud'),
            titulo: String(p.titulo || `OT ERP · ${String(p.producto || '')}`),
            estado: 'Pendiente',
            obs: String(p.obs || 'Importada desde API ERP'),
          };
          createdRecords.push(otRec);
          ackIds.push(cmd.id);
        } else if (cmd.kind === 'recepcion') {
          const p = cmd.payload;
          const recp: AppccRecord = {
            id: `recepcion_${cmd.id}`,
            type: 'recepcion',
            ts: Date.now(),
            fecha: String(p.fecha || todayStr()),
            hora: nowTimeStr(),
            instalacionId: 'inst_ventilla',
            instalacionName: 'Obrador Ventilla',
            registradoPor: 'API ERP',
            producto: String(p.producto || ''),
            materia: String(p.materia || p.producto || ''),
            lote: String(p.lote || ''),
            cantidad: Number(p.cantidad || 0),
            kg: Number(p.kg || p.cantidad || 0),
            ud: String(p.ud || 'kg'),
            proveedor: String(p.proveedor || 'ERP Externo'),
            albaran: String(p.albaran || ''),
            caducidad: String(p.caducidad || ''),
            ok: 'Conforme',
            obs: String(p.obs || 'Recepción API ERP'),
          };
          const movs = buildStockMovementsForRecord(recp, dbRef.current.recetas, dbRef.current.records);
          createdRecords.push(recp, ...movs);
          ackIds.push(cmd.id);
        } else if (cmd.kind === 'receta') {
          const p = cmd.payload;
          const prod = String(p.producto || '').trim();
          const newRec: Receta = {
            id: `rec_erp_${makeSiglas(prod).toLowerCase()}_${cmd.id.slice(-5)}`,
            producto: prod,
            siglas: String(p.siglas || makeSiglas(prod)),
            pesoUnitarioG: p.pesoUnitarioG ? Number(p.pesoUnitarioG) : undefined,
            activo: true,
            origenErp: 'odoo',
            notas: String(p.notas || 'Sincronizada vía API ERP'),
            ingredientes: Array.isArray(p.ingredientes) ? (p.ingredientes as Receta['ingredientes']) : [],
            updatedAt: new Date().toISOString(),
          };
          persistDb((prev) => ({
            ...prev,
            recetas: [...prev.recetas.filter((r) => r.producto.toLowerCase() !== prod.toLowerCase()), newRec],
          }));
          await saveRecetaToFirestore(newRec, cloudUser.uid).catch(() => {});
          ackIds.push(cmd.id);
        }
      }

      if (createdRecords.length > 0) {
        persistDb((prev) => ({
          ...prev,
          records: [...createdRecords, ...prev.records].slice(0, 4000),
        }));
        await upsertRecordsToFirestore(createdRecords, cloudUser.uid).catch(() => {});
        notify(`ERP sincronizó ${createdRecords.length} registro(s) al obrador`);
      }

      if (ackIds.length > 0) {
        await fetch('/api/erp/v1/inbox/ack', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ ids: ackIds }),
        }).catch(() => {});
      }
    };

    (async () => {
      try {
        const token = await cloudUser.getIdToken();
        if (cancelled) return;

        const initRes = await fetch('/api/erp/v1/inbox', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (initRes.ok) {
          const data = (await initRes.json()) as { items?: ErpInboxCommand[] };
          if (data.items?.length) {
            await ingestCommands(data.items, token);
          }
        }

        if (cancelled) return;
        const ticketRes = await fetch('/api/erp/v1/inbox/stream-ticket', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!ticketRes.ok || cancelled) return;
        const ticketData = (await ticketRes.json()) as { ticket?: string };
        if (!ticketData.ticket || cancelled) return;

        es = new EventSource(`/api/erp/v1/inbox/stream?ticket=${encodeURIComponent(ticketData.ticket)}`);
        es.addEventListener('erp_command', (evt) => {
          try {
            const cmd = JSON.parse((evt as MessageEvent).data) as ErpInboxCommand;
            void ingestCommands([cmd], token);
          } catch {
            // ignore
          }
        });
      } catch {
        // ignore if offline
      }
    })();

    return () => {
      cancelled = true;
      es?.close();
    };
  }, [cloudStatus.authorized, cloudUser, notify, persistDb]);

  const signInCloud = useCallback(async () => {
    try {
      const user = await signInWithGoogleCloud();
      notify(`Conectado a la nube como ${user.email || user.displayName || 'Google'}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo iniciar sesión en la nube';
      notify(msg, 'error');
      throw err;
    }
  }, [notify]);

  const signOutCloud = useCallback(async () => {
    await signOutFirebaseCloud();
    notify('Sesión de nube desconectada (modo local activo)');
  }, [notify]);

  const getFirebaseIdToken = useCallback(async () => {
    const u = cloudUserRef.current;
    if (!u) return null;
    return u.getIdToken();
  }, []);

  const unlockPinVaultWithPin = useCallback(
    async (pin: string) => {
      if (!RolePolicy.canViewPins(session)) return false;
      const cleanPin = String(pin || '').trim();
      const bucket = `vault:${session?.workerId || 'calidad'}`;
      assertPinNotLocked(bucket);
      const calidadWorker = db.workers.find(
        (w) => w.activo && w.deptos.includes('resp_calidad') && (w.id === session?.workerId || w.nombre === session?.operario),
      );
      if (!calidadWorker || !(await verifyPinHash(cleanPin, calidadWorker.pinHash))) {
        registerPinFailure(bucket);
        return false;
      }
      clearPinFailures(bucket);
      activeCalidadPinRef.current = cleanPin;
      const localMap = await unlockEncryptedCalidadVault(cleanPin);
      if (localMap) {
        setPinVault((prev) => ({ ...localMap, ...prev }));
      }
      return true;
    },
    [assertPinNotLocked, clearPinFailures, db.workers, registerPinFailure, session],
  );

  const loginWithPin = useCallback(
    async (deptId: RoleId, pin: string, instalacionId: string) => {
      const dept = DEPT_SEEDS.find((d) => d.id === deptId);
      if (!dept) throw new Error('Departamento no encontrado.');
      const cleanPin = String(pin || '').trim();
      if (!/^\d{4,6}$/.test(cleanPin)) throw new Error('El PIN debe tener entre 4 y 6 dígitos.');

      const bucket = `login:${deptId}`;
      assertPinNotLocked(bucket);

      let matchedWorker: Worker | null = null;
      for (const w of db.workers) {
        if (!w.activo || !w.deptos.includes(deptId)) continue;
        if (await verifyPinHash(cleanPin, w.pinHash)) {
          matchedWorker = w;
          break;
        }
      }
      if (!matchedWorker) {
        registerPinFailure(bucket);
        throw new Error(`PIN incorrecto o trabajador no asignado a ${dept.label}.`);
      }
      clearPinFailures(bucket);

      // Transparently upgrade legacy SHA-256 hash to PBKDF2-SHA256 on successful login
      if (!matchedWorker.pinHash.startsWith('pbkdf2$v1$')) {
        const upgradedHash = await hashPin(cleanPin);
        const updatedWorker: Worker = { ...matchedWorker, pinHash: upgradedHash, updatedAt: new Date().toISOString() };
        matchedWorker = updatedWorker;
        persistDb((prev) => ({
          ...prev,
          workers: prev.workers.map((x) => (x.id === updatedWorker.id ? updatedWorker : x)),
        }));
        if (cloudUserRef.current && cloudAuthorizedRef.current) {
          void saveWorkerToFirestore(updatedWorker, cloudUserRef.current.uid).catch(() => {});
        }
      }

      if (dept.id === 'resp_calidad') {
        activeCalidadPinRef.current = cleanPin;
        const unlocked = await unlockEncryptedCalidadVault(cleanPin);
        if (unlocked) {
          setPinVault(unlocked);
        } else {
          setPinVault({ [matchedWorker.id]: cleanPin });
          await saveEncryptedCalidadVault({ [matchedWorker.id]: cleanPin }, cleanPin);
        }
      } else {
        activeCalidadPinRef.current = null;
        setPinVault({});
      }

      const inst =
        db.instalaciones.find((i) => i.id === instalacionId && i.active) ||
        db.instalaciones.find((i) => i.active) ||
        db.instalaciones[0];

      const nextSession: SessionState = {
        id: dept.id,
        label: dept.label,
        readOnly: dept.readOnly,
        operario: matchedWorker.nombre,
        workerId: matchedWorker.id,
        instalacionId: inst?.id || 'inst_ventilla',
        instalacionName: inst?.name || 'Obrador Ventilla',
        mods: dept.mods,
        loginAt: new Date().toISOString(),
      };

      const logRec: AppccRecord = {
        id: `log_${uid()}`,
        type: 'audit_log',
        ts: Date.now(),
        fecha: todayStr(),
        hora: nowTimeStr(),
        instalacionId: nextSession.instalacionId,
        instalacionName: nextSession.instalacionName,
        registradoPor: matchedWorker.nombre,
        deptId: dept.id,
        evento: 'login',
        detalle: `Acceso a ${dept.label} en ${nextSession.instalacionName}`,
      };

      persistDb((prev) => ({
        ...prev,
        records: [logRec, ...prev.records].slice(0, 4000),
      }));
      void pushOrQueueRecords([logRec]);

      setSession(nextSession);
      saveSession(nextSession);
      setActiveMod(dept.mods[0] || 'dashboard');
      notify(`Sesión iniciada: ${matchedWorker.nombre} (${dept.label})`);
    },
    [
      assertPinNotLocked,
      clearPinFailures,
      db.instalaciones,
      db.workers,
      notify,
      persistDb,
      pushOrQueueRecords,
      registerPinFailure,
    ],
  );

  const loginCalidadFromAuthorizedCloud = useCallback(
    async (instalacionId: string) => {
      if (!isCloudCalidadAuthorized || !cloudUserRef.current) {
        throw new Error('Acceso directo reservado únicamente a la cuenta Google autorizada de Calidad.');
      }
      const dept = DEPT_SEEDS.find((d) => d.id === 'resp_calidad');
      if (!dept) throw new Error('Perfil Resp. Calidad no configurado.');
      const calidadWorker =
        db.workers.find((w) => w.activo && w.deptos.includes('resp_calidad')) || {
          id: 'w_elena',
          nombre: cloudUserRef.current.displayName || 'Resp. Calidad',
        };
      const inst =
        db.instalaciones.find((i) => i.id === instalacionId && i.active) ||
        db.instalaciones.find((i) => i.active) ||
        db.instalaciones[0];

      const nextSession: SessionState = {
        id: dept.id,
        label: dept.label,
        readOnly: dept.readOnly,
        operario: calidadWorker.nombre,
        workerId: calidadWorker.id,
        instalacionId: inst?.id || 'inst_ventilla',
        instalacionName: inst?.name || 'Obrador Ventilla',
        mods: dept.mods,
        loginAt: new Date().toISOString(),
      };

      const logRec: AppccRecord = {
        id: `log_${uid()}`,
        type: 'audit_log',
        ts: Date.now(),
        fecha: todayStr(),
        hora: nowTimeStr(),
        instalacionId: nextSession.instalacionId,
        instalacionName: nextSession.instalacionName,
        registradoPor: calidadWorker.nombre,
        deptId: dept.id,
        evento: 'login_cloud_calidad',
        detalle: `Acceso directo Resp. Calidad (${cloudUserRef.current.email || 'Google'}) en ${nextSession.instalacionName}`,
      };

      persistDb((prev) => ({
        ...prev,
        records: [logRec, ...prev.records].slice(0, 4000),
      }));
      void pushOrQueueRecords([logRec]);

      setSession(nextSession);
      saveSession(nextSession);
      setActiveMod(dept.mods[0] || 'dashboard');
      notify(`Sesión Calidad verificada: ${calidadWorker.nombre}`);
    },
    [db.instalaciones, db.workers, isCloudCalidadAuthorized, notify, persistDb, pushOrQueueRecords],
  );

  const logout = useCallback(() => {
    activeCalidadPinRef.current = null;
    setPinVault({});
    setSession(null);
    saveSession(null);
  }, []);

  // Kiosk tablet inactivity auto-lock (returns to PIN login without clearing cloud auth or local outbox)
  useEffect(() => {
    if (!session || kioskLockMinutes <= 0 || typeof window === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const ms = kioskLockMinutes * 60_000;

    const arm = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        logout();
        notify(`Terminal bloqueado tras ${kioskLockMinutes} min de inactividad`, 'warn');
      }, ms);
    };

    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const;
    events.forEach((ev) => window.addEventListener(ev, arm, { passive: true }));
    arm();
    return () => {
      if (timer) clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, arm));
    };
  }, [kioskLockMinutes, logout, notify, session]);

  const switchSessionInstalacion = useCallback(
    (instalacionId: string) => {
      if (!RolePolicy.isCalidad(session)) return;
      const inst = db.instalaciones.find((i) => i.id === instalacionId);
      if (!inst || !session) return;
      const next: SessionState = {
        ...session,
        instalacionId: inst.id,
        instalacionName: inst.name,
      };
      setSession(next);
      saveSession(next);
      notify(`Sede activa: ${inst.name}`);
    },
    [db.instalaciones, notify, session],
  );

  const addRecord = useCallback(
    async (type: RecordType, payload: Record<string, unknown>, opts?: AddRecordOptions) => {
      if (!session) throw new Error('Sesión no iniciada.');
      if (session.readOnly && type !== 'ot' && type !== 'ot_cierre' && type !== 'stock_min' && type !== 'stock_seg') {
        throw new Error('Tu perfil actual es de solo lectura para este registro.');
      }
      if (type === 'ot' && !RolePolicy.canCreateOt(session)) {
        throw new Error('Solo Resp. Producción o Dirección pueden abrir órdenes de trabajo.');
      }
      if (type === 'ot_cierre' && !RolePolicy.canCloseOt(session)) {
        throw new Error('Tu departamento no está autorizado para cerrar órdenes de trabajo.');
      }

      let signMeta: Partial<AppccRecord> = {};
      if (opts?.signOffPin) {
        const signerName = opts.signOffOperario || session.operario;
        const signBucket = `sign:${signerName.toLowerCase()}`;
        assertPinNotLocked(signBucket);
        try {
          const w = await verifyWorkerPin(db.workers, signerName, opts.signOffPin);
          clearPinFailures(signBucket);
          signMeta = {
            firmadoPor: w.nombre,
            firmaTs: new Date().toISOString(),
            firmaOk: true,
          };
        } catch (err) {
          registerPinFailure(signBucket);
          throw err;
        }
      }

      const instId = String(payload.instalacionId || session.instalacionId || 'inst_ventilla');
      const instObj = db.instalaciones.find((i) => i.id === instId);

      const newRec: AppccRecord = {
        ...payload,
        id: `${type}_${uid()}`,
        type,
        ts: Date.now(),
        fecha: String(payload.fecha || todayStr()),
        hora: payload.hora ? String(payload.hora) : nowTimeStr(),
        instalacionId: instId,
        instalacionName: String(payload.instalacionName || instObj?.name || session.instalacionName),
        registradoPor: String(payload.registradoPor || signMeta.firmadoPor || session.operario),
        deptId: session.id,
        ...signMeta,
      };

      let autoAlertTriggered: AppccRecord | null = null;
      let createdBatch: AppccRecord[] = [newRec];

      persistDb((prev) => {
        const additions: AppccRecord[] = [newRec];
        if (!opts?.skipAutoStock) {
          const stockMovs = buildStockMovementsForRecord(newRec, prev.recetas, prev.records);
          additions.push(...stockMovs);
        }
        const autoNc = buildAutoNcForRecord(newRec, prev.limits, prev.alertConfig, prev.records, prev.equipos);
        if (autoNc) {
          autoAlertTriggered = autoNc;
          additions.push(autoNc);
        }
        createdBatch = additions;
        return {
          ...prev,
          records: [...additions, ...prev.records].slice(0, 4000),
        };
      });

      if (autoAlertTriggered) {
        notify(`Alerta PCC/PRP generada: ${(autoAlertTriggered as AppccRecord).titulo}`, 'warn');
      }

      void pushOrQueueRecords(createdBatch);
      void dispatchWebhookIfConfigured(newRec);

      if (db.erpConfig.supabaseSyncEnabled && db.erpConfig.supabaseUrl && db.erpConfig.supabaseAnonKey) {
        pushRecordToSupabaseOptional(newRec, db.erpConfig.supabaseUrl, db.erpConfig.supabaseAnonKey).catch(() => {});
      }

      return newRec;
    },
    [
      assertPinNotLocked,
      clearPinFailures,
      db.erpConfig.supabaseAnonKey,
      db.erpConfig.supabaseSyncEnabled,
      db.erpConfig.supabaseUrl,
      db.instalaciones,
      db.workers,
      dispatchWebhookIfConfigured,
      notify,
      persistDb,
      pushOrQueueRecords,
      registerPinFailure,
      session,
    ],
  );

  const updateRecord = useCallback(
    async (id: string, patch: Partial<AppccRecord>) => {
      if (!session || session.id === 'inspector') {
        throw new Error('Operación no permitida para tu perfil.');
      }
      let updated: AppccRecord | null = null;
      persistDb((prev) => ({
        ...prev,
        records: prev.records.map((r) => {
          if (r.id !== id) return r;
          updated = { ...r, ...patch };
          return updated;
        }),
      }));
      if (updated && cloudUserRef.current && cloudAuthorizedRef.current) {
        await updateRecordInFirestore(updated, 'estado').catch(() => {});
      }
    },
    [persistDb, session],
  );

  const verifyRecordCalidad = useCallback(
    async (recordId: string, nombre: string, pin: string, note: string) => {
      if (!RolePolicy.canVerifyAppcc(session)) {
        throw new Error('Solo Resp. Calidad o Dirección pueden firmar la verificación.');
      }
      const bucket = `verify:${nombre.toLowerCase()}`;
      assertPinNotLocked(bucket);
      let w: Worker;
      try {
        w = await verifyWorkerPin(db.workers, nombre, pin);
        clearPinFailures(bucket);
      } catch (err) {
        registerPinFailure(bucket);
        throw err;
      }
      if (!w.deptos.includes('resp_calidad') && !w.deptos.includes('direccion')) {
        throw new Error('La 2ª firma requiere PIN de Resp. Calidad o Dirección.');
      }
      const nowIso = new Date().toISOString();
      let updated: AppccRecord | null = null;
      persistDb((prev) => ({
        ...prev,
        records: prev.records.map((r) => {
          if (r.id !== recordId) return r;
          updated = {
            ...r,
            verified: true,
            verifiedBy: w.nombre,
            firmaCalidadPor: w.nombre,
            firmaCalidadTs: nowIso,
            firmaCalidadOk: true,
            verifyNote: note.trim() || undefined,
          };
          return updated;
        }),
      }));
      if (updated && cloudUserRef.current && cloudAuthorizedRef.current) {
        await updateRecordInFirestore(updated, 'verified').catch(() => {});
      }
      notify(`Verificado por Calidad (${w.nombre})`);
    },
    [assertPinNotLocked, clearPinFailures, db.workers, notify, persistDb, registerPinFailure, session],
  );

  const amendRecord = useCallback(
    async (recordId: string, changes: Record<string, unknown>, motivo: string) => {
      if (!RolePolicy.canAmendRecords(session)) {
        throw new Error('Solo Resp. Calidad o Dirección pueden enmendar registros.');
      }
      if (motivo.trim().length < 3) {
        throw new Error('El motivo de la corrección es obligatorio (mín. 3 caracteres).');
      }
      let updated: AppccRecord | null = null;
      persistDb((prev) => ({
        ...prev,
        records: prev.records.map((r) => {
          if (r.id !== recordId) return r;
          const resolvedChanges = { ...changes };
          if (typeof resolvedChanges.instalacionId === 'string' && !resolvedChanges.instalacionName) {
            const instObj = prev.instalaciones.find((i) => i.id === resolvedChanges.instalacionId);
            if (instObj) resolvedChanges.instalacionName = instObj.name;
          }
          const antes: Record<string, unknown> = {};
          for (const k of Object.keys(resolvedChanges)) {
            antes[k] = r[k];
          }
          const amendment = {
            ts: new Date().toISOString(),
            por: session?.operario || 'Calidad',
            dept: session?.label || 'Calidad',
            motivo: motivo.trim(),
            antes,
            despues: resolvedChanges,
          };
          updated = {
            ...r,
            ...resolvedChanges,
            modificaciones: [...(r.modificaciones || []), amendment],
          };
          return updated;
        }),
      }));
      if (updated && cloudUserRef.current && cloudAuthorizedRef.current) {
        await updateRecordInFirestore(updated, 'admin').catch(() => {});
      }
      notify('Registro corregido con traza de auditoría');
    },
    [notify, persistDb, session],
  );

  const saveInstalacion = useCallback(
    (inst: Partial<Instalacion> & { name: string }) => {
      if (!RolePolicy.canManageCatalog(session)) {
        notify('Solo Calidad o Dirección pueden modificar instalaciones.', 'error');
        return;
      }
      const id = inst.id || `inst_${uid().slice(0, 8)}`;
      const entry: Instalacion = {
        id,
        name: inst.name.trim(),
        code: (inst.code || inst.name.slice(0, 8)).toUpperCase(),
        tipo: inst.tipo || 'obrador',
        direccion: inst.direccion?.trim() || '',
        active: inst.active !== false,
        createdAt: inst.createdAt || new Date().toISOString(),
      };
      let nextInsts: Instalacion[] = [];
      let nextZonas: Record<string, string[]> = {};
      persistDb((prev) => {
        const exists = prev.instalaciones.some((i) => i.id === id);
        nextInsts = exists
          ? prev.instalaciones.map((i) => (i.id === id ? entry : i))
          : [...prev.instalaciones, entry];
        nextZonas = prev.zonasByInst[id]
          ? prev.zonasByInst
          : { ...prev.zonasByInst, [id]: ['Obrador', 'Cámaras', 'Utensilios', 'Suelos', 'Baños'] };
        return {
          ...prev,
          instalaciones: nextInsts,
          zonasByInst: nextZonas,
        };
      });
      if (cloudUserRef.current && cloudAuthorizedRef.current) {
        void saveSettingToFirestore('instalaciones', { items: nextInsts }, cloudUserRef.current.uid).catch(() => {});
        void saveSettingToFirestore('zonas', { map: nextZonas }, cloudUserRef.current.uid).catch(() => {});
      }
      notify(`Instalación guardada: ${entry.name}`);
    },
    [notify, persistDb, session],
  );

  const deleteInstalacion = useCallback(
    (id: string) => {
      if (!RolePolicy.canManageCatalog(session)) {
        notify('Solo Calidad o Dirección pueden eliminar instalaciones.', 'error');
        return;
      }
      if (id === 'inst_ventilla') {
        notify('La sede principal Obrador Ventilla no se puede eliminar.', 'error');
        return;
      }
      let nextInsts: Instalacion[] = [];
      persistDb((prev) => {
        nextInsts = prev.instalaciones.filter((i) => i.id !== id);
        return { ...prev, instalaciones: nextInsts };
      });
      if (cloudUserRef.current && cloudAuthorizedRef.current) {
        void saveSettingToFirestore('instalaciones', { items: nextInsts }, cloudUserRef.current.uid).catch(() => {});
      }
      notify('Instalación eliminada');
    },
    [notify, persistDb, session],
  );

  const saveEquipo = useCallback(
    (eq: Partial<EquipoFrio> & { name: string; instalacionId: string; tipo: string }) => {
      if (!RolePolicy.canManageCatalog(session)) {
        notify('Solo Calidad o Dirección pueden configurar equipos.', 'error');
        return;
      }
      const id = eq.id || `eq_${uid().slice(0, 8)}`;
      const entry: EquipoFrio = {
        id,
        name: eq.name.trim(),
        instalacionId: eq.instalacionId,
        tipo: eq.tipo || 'Frío positivo',
        tempMin:
          eq.tempMin !== undefined && eq.tempMin !== null && !Number.isNaN(Number(eq.tempMin))
            ? Number(eq.tempMin)
            : null,
        tempMax:
          eq.tempMax !== undefined && eq.tempMax !== null && !Number.isNaN(Number(eq.tempMax))
            ? Number(eq.tempMax)
            : null,
        patronCalibracion: eq.patronCalibracion?.trim() || undefined,
        frecuenciaCalibracion: eq.frecuenciaCalibracion || 'mensual',
        notas: eq.notas?.trim() || undefined,
        active: eq.active !== false,
        updatedAt: new Date().toISOString(),
      };
      let nextEquipos: EquipoFrio[] = [];
      persistDb((prev) => {
        const exists = prev.equipos.some((e) => e.id === id);
        nextEquipos = exists ? prev.equipos.map((e) => (e.id === id ? entry : e)) : [...prev.equipos, entry];
        return { ...prev, equipos: nextEquipos };
      });
      if (cloudUserRef.current && cloudAuthorizedRef.current) {
        void saveSettingToFirestore('equipos', { items: nextEquipos }, cloudUserRef.current.uid).catch(() => {});
      }
      notify(`Equipo guardado: ${entry.name}`);
    },
    [notify, persistDb, session],
  );

  const deleteEquipo = useCallback(
    (id: string) => {
      if (!RolePolicy.canManageCatalog(session)) {
        notify('Solo Calidad o Dirección pueden eliminar equipos.', 'error');
        return;
      }
      let nextEquipos: EquipoFrio[] = [];
      persistDb((prev) => {
        nextEquipos = prev.equipos.filter((e) => e.id !== id);
        return { ...prev, equipos: nextEquipos };
      });
      if (cloudUserRef.current && cloudAuthorizedRef.current) {
        void saveSettingToFirestore('equipos', { items: nextEquipos }, cloudUserRef.current.uid).catch(() => {});
      }
      notify('Equipo eliminado');
    },
    [notify, persistDb, session],
  );

  const saveZonasForInstalacion = useCallback(
    (instalacionId: string, zonas: string[]) => {
      if (!RolePolicy.canManageCatalog(session)) {
        notify('Solo Calidad o Dirección pueden gestionar zonas de limpieza.', 'error');
        return;
      }
      const clean = Array.from(new Set(zonas.map((z) => z.trim()).filter(Boolean)));
      let nextZonas: Record<string, string[]> = {};
      let nextSchedules: Record<string, Record<string, CleaningFrequency>> = {};
      persistDb((prev) => {
        nextZonas = { ...prev.zonasByInst, [instalacionId]: clean };
        nextSchedules = prev.zonasScheduleByInst || {};
        return { ...prev, zonasByInst: nextZonas };
      });
      if (cloudUserRef.current && cloudAuthorizedRef.current) {
        void saveSettingToFirestore(
          'zonas',
          { map: nextZonas, schedules: nextSchedules },
          cloudUserRef.current.uid,
        ).catch(() => {});
      }
      notify('Zonas de limpieza actualizadas');
    },
    [notify, persistDb, session],
  );

  const saveZonasSchedule = useCallback(
    (instalacionId: string, schedules: Record<string, CleaningFrequency>) => {
      if (!RolePolicy.canManageCatalog(session)) {
        notify('Solo Calidad o Dirección pueden planificar frecuencias de limpieza.', 'error');
        return;
      }
      let nextZonas: Record<string, string[]> = {};
      let nextSchedules: Record<string, Record<string, CleaningFrequency>> = {};
      persistDb((prev) => {
        nextZonas = prev.zonasByInst;
        nextSchedules = {
          ...(prev.zonasScheduleByInst || {}),
          [instalacionId]: schedules,
        };
        return { ...prev, zonasScheduleByInst: nextSchedules };
      });
      if (cloudUserRef.current && cloudAuthorizedRef.current) {
        void saveSettingToFirestore(
          'zonas',
          { map: nextZonas, schedules: nextSchedules },
          cloudUserRef.current.uid,
        ).catch(() => {});
      }
      notify('Frecuencias de limpieza actualizadas');
    },
    [notify, persistDb, session],
  );

  const saveWorker = useCallback(
    async (w: Partial<Worker> & { nombre: string; deptos: RoleId[]; newPin?: string }) => {
      if (!RolePolicy.canManageCatalog(session)) {
        throw new Error('No tienes permisos para administrar personal.');
      }
      const id = w.id || `w_${uid().slice(0, 8)}`;
      let pinHash = w.pinHash || '';
      const cleanNewPin = w.newPin?.trim() || '';

      if (cleanNewPin) {
        if (!RolePolicy.canViewPins(session)) {
          throw new Error('Solo el Responsable de Calidad puede asignar o restablecer códigos PIN.');
        }
        if (!/^\d{4,6}$/.test(cleanNewPin)) {
          throw new Error('El PIN personal debe tener de 4 a 6 dígitos.');
        }
        if (isTrivialPin(cleanNewPin)) {
          throw new Error('Elige un PIN más seguro (evita dígitos repetidos o secuencias como 1234).');
        }
        for (const other of db.workers) {
          if (other.id === id) continue;
          if (await verifyPinHash(cleanNewPin, other.pinHash)) {
            throw new Error('Ese PIN ya está asignado a otro trabajador.');
          }
        }
        pinHash = await hashPin(cleanNewPin);
      }
      if (!pinHash) throw new Error('Asigna un PIN inicial (requiere sesión Resp. Calidad).');

      const entry: Worker = {
        id,
        nombre: w.nombre.trim(),
        deptos: w.deptos.length ? w.deptos : ['produccion'],
        instalacionId: w.instalacionId ?? null,
        pinHash,
        activo: w.activo !== false,
        updatedAt: new Date().toISOString(),
      };
      persistDb((prev) => {
        const exists = prev.workers.some((x) => x.id === id);
        return {
          ...prev,
          workers: exists ? prev.workers.map((x) => (x.id === id ? entry : x)) : [...prev.workers, entry],
        };
      });

      if (cleanNewPin && RolePolicy.canViewPins(session)) {
        const nextVault = { ...pinVaultRef.current, [id]: cleanNewPin };
        setPinVault(nextVault);
        if (entry.deptos.includes('resp_calidad') && entry.id === session?.workerId) {
          activeCalidadPinRef.current = cleanNewPin;
        }
        if (activeCalidadPinRef.current) {
          await saveEncryptedCalidadVault(nextVault, activeCalidadPinRef.current);
        }
        if (isCloudCalidadAuthorized && cloudUserRef.current) {
          await savePinToCalidadVaultFirestore(id, cleanNewPin, cloudUserRef.current.uid).catch(() => {});
        }
      }

      if (cloudUserRef.current && cloudAuthorizedRef.current) {
        await saveWorkerToFirestore(entry, cloudUserRef.current.uid).catch(() => {});
      }
      notify(`Trabajador guardado: ${entry.nombre}`);
    },
    [db.workers, isCloudCalidadAuthorized, notify, persistDb, session],
  );

  const toggleWorkerActive = useCallback(
    (id: string) => {
      if (!RolePolicy.canManageCatalog(session)) {
        notify('No tienes permisos para activar o desactivar trabajadores.', 'error');
        return;
      }
      let updatedWorker: Worker | null = null;
      persistDb((prev) => ({
        ...prev,
        workers: prev.workers.map((w) => {
          if (w.id !== id) return w;
          updatedWorker = { ...w, activo: !w.activo };
          return updatedWorker;
        }),
      }));
      if (updatedWorker && cloudUserRef.current && cloudAuthorizedRef.current) {
        void saveWorkerToFirestore(updatedWorker, cloudUserRef.current.uid).catch(() => {});
      }
      notify('Estado del trabajador actualizado');
    },
    [notify, persistDb, session],
  );

  const saveReceta = useCallback(
    (rec: Partial<Receta> & { producto: string; ingredientes: Receta['ingredientes'] }) => {
      if (!RolePolicy.canManageCatalog(session)) {
        notify('Solo Calidad o Dirección pueden gestionar recetas maestras.', 'error');
        return;
      }
      const id = rec.id || `rec_${uid().slice(0, 8)}`;
      const entry: Receta = {
        id,
        producto: rec.producto.trim(),
        siglas: (rec.siglas || rec.producto.slice(0, 4)).toUpperCase(),
        pesoUnitarioG: rec.pesoUnitarioG ? Number(rec.pesoUnitarioG) : undefined,
        activo: rec.activo !== false,
        notas: rec.notas || '',
        alergenos: Array.isArray(rec.alergenos) ? rec.alergenos : [],
        origenErp: rec.origenErp || 'manual',
        ingredientes: rec.ingredientes.filter((i) => i.nombre.trim() && i.cantidadTeorica > 0),
        updatedAt: new Date().toISOString(),
      };
      persistDb((prev) => {
        const exists = prev.recetas.some((r) => r.id === id);
        return {
          ...prev,
          recetas: exists ? prev.recetas.map((r) => (r.id === id ? entry : r)) : [...prev.recetas, entry],
        };
      });
      if (cloudUserRef.current && cloudAuthorizedRef.current) {
        void saveRecetaToFirestore(entry, cloudUserRef.current.uid).catch(() => {});
      }
      notify(`Receta guardada: ${entry.producto}`);
    },
    [notify, persistDb, session],
  );

  const deleteReceta = useCallback(
    (id: string) => {
      if (!RolePolicy.canManageCatalog(session)) {
        notify('Solo Calidad o Dirección pueden eliminar recetas.', 'error');
        return;
      }
      persistDb((prev) => ({
        ...prev,
        recetas: prev.recetas.filter((r) => r.id !== id),
      }));
      if (cloudUserRef.current && cloudAuthorizedRef.current) {
        void deleteRecetaFromFirestore(id).catch(() => {});
      }
      notify('Receta eliminada');
    },
    [notify, persistDb, session],
  );

  const mergeOdooRecipes = useCallback(
    (items: Receta[]) => {
      if (!RolePolicy.canManageCatalog(session)) {
        notify('Solo Calidad o Dirección pueden importar recetas del ERP.', 'error');
        return 0;
      }
      let count = 0;
      persistDb((prev) => {
        const kept = prev.recetas.filter((r) => r.origenErp !== 'odoo');
        count = items.length;
        return {
          ...prev,
          recetas: [...kept, ...items],
        };
      });
      if (cloudUserRef.current && cloudAuthorizedRef.current) {
        for (const r of items) {
          void saveRecetaToFirestore(r, cloudUserRef.current.uid).catch(() => {});
        }
      }
      return count;
    },
    [notify, persistDb, session],
  );

  const importRecipesCsv = useCallback(
    (items: Receta[]) => {
      if (!RolePolicy.canManageCatalog(session)) {
        notify('Solo Calidad o Dirección pueden importar recetas desde CSV.', 'error');
        return 0;
      }
      if (!items.length) return 0;
      const synced: Receta[] = [];
      persistDb((prev) => {
        const nextList = [...prev.recetas];
        for (const item of items) {
          const idx = nextList.findIndex(
            (r) => r.producto.trim().toLowerCase() === item.producto.trim().toLowerCase(),
          );
          if (idx >= 0) {
            const merged: Receta = {
              ...nextList[idx],
              ...item,
              id: nextList[idx].id,
              updatedAt: new Date().toISOString(),
            };
            nextList[idx] = merged;
            synced.push(merged);
          } else {
            nextList.push(item);
            synced.push(item);
          }
        }
        return { ...prev, recetas: nextList };
      });
      if (cloudUserRef.current && cloudAuthorizedRef.current) {
        for (const r of synced) {
          void saveRecetaToFirestore(r, cloudUserRef.current.uid).catch(() => {});
        }
      }
      notify(`Importadas ${synced.length} receta(s) desde CSV`);
      return synced.length;
    },
    [notify, persistDb, session],
  );

  const saveLimits = useCallback(
    (limits: LimitsConfig) => {
      if (!RolePolicy.canManageCatalog(session)) {
        notify('Solo Calidad o Dirección pueden modificar límites críticos.', 'error');
        return;
      }
      const nextLimits = { ...limits, updatedAt: new Date().toISOString() };
      persistDb((prev) => ({
        ...prev,
        limits: nextLimits,
      }));
      if (cloudUserRef.current && cloudAuthorizedRef.current) {
        void saveSettingToFirestore('limits', nextLimits as unknown as Record<string, unknown>, cloudUserRef.current.uid).catch(() => {});
      }
      notify('Límites críticos actualizados');
    },
    [notify, persistDb, session],
  );

  const saveAlertConfig = useCallback(
    (cfg: AlertConfig) => {
      if (!RolePolicy.canManageCatalog(session)) {
        notify('Solo Calidad o Dirección pueden modificar reglas de alertas.', 'error');
        return;
      }
      const nextCfg = { ...cfg, updatedAt: new Date().toISOString() };
      persistDb((prev) => ({
        ...prev,
        alertConfig: nextCfg,
      }));
      if (cloudUserRef.current && cloudAuthorizedRef.current) {
        void saveSettingToFirestore('alerts', nextCfg as unknown as Record<string, unknown>, cloudUserRef.current.uid).catch(() => {});
      }
      notify('Reglas de alertas automáticas guardadas');
    },
    [notify, persistDb, session],
  );

  const saveErpConfig = useCallback(
    (cfg: ErpConfig) => {
      if (!RolePolicy.canManageCatalog(session)) {
        notify('Solo Calidad o Dirección pueden configurar la integración ERP.', 'error');
        return;
      }
      persistDb((prev) => ({
        ...prev,
        erpConfig: cfg,
      }));
      if (cloudUserRef.current && cloudAuthorizedRef.current) {
        void saveSettingToFirestore('erp', sanitizeErpConfigForCloud(cfg), cloudUserRef.current.uid).catch(() => {});
      }
      notify('Configuración ERP y nube guardada');
    },
    [notify, persistDb, session],
  );

  const restoreBackup = useCallback(
    (backup: AppccDatabaseState) => {
      if (!RolePolicy.canManageCatalog(session)) {
        notify('Solo Calidad o Dirección pueden restaurar copias de seguridad.', 'error');
        return;
      }
      const cleanBackup = sanitizeDatabaseForLocalStorage({
        ...dbRef.current,
        ...backup,
        workers:
          Array.isArray(backup.workers) && backup.workers.length > 0
            ? backup.workers.map((w) => {
                const existing = dbRef.current.workers.find((x) => x.id === w.id);
                return {
                  id: w.id,
                  nombre: w.nombre,
                  deptos: w.deptos,
                  instalacionId: w.instalacionId ?? null,
                  pinHash: w.pinHash && w.pinHash.length >= 32 ? w.pinHash : existing?.pinHash || '',
                  activo: w.activo !== false,
                  createdAt: w.createdAt,
                  updatedAt: w.updatedAt,
                };
              }).filter((w) => w.pinHash)
            : dbRef.current.workers,
      });
      persistDb(() => cleanBackup);
      if (cloudUserRef.current && cloudAuthorizedRef.current) {
        void pushOrQueueRecords(cleanBackup.records.slice(0, 150));
      }
      notify('Copia de seguridad restaurada correctamente');
    },
    [notify, persistDb, pushOrQueueRecords, session],
  );

  const clearOperationalRecords = useCallback(() => {
    if (!RolePolicy.canManageCatalog(session)) {
      notify('Solo Calidad o Dirección pueden limpiar registros operativos.', 'error');
      return;
    }
    persistDb((prev) => ({
      ...prev,
      records: [],
    }));
    notify('Registros operativos puestos a cero en dispositivo (catálogos conservados)', 'warn');
  }, [notify, persistDb, session]);

  const runDailyAlertCheck = useCallback(() => {
    let createdCount = 0;
    let newNcsCreated: AppccRecord[] = [];
    const today = todayStr();
    persistDb((prev) => {
      if (!prev.alertConfig.enabled) return prev;
      const newNcs: AppccRecord[] = [];
      const existingTitles = new Set(
        prev.records.filter((r) => r.type === 'nc' && r.estado !== 'Cerrada').map((r) => String(r.titulo)),
      );

      if (prev.alertConfig.caducidad) {
        const receps = prev.records.filter((r) => r.type === 'recepcion' && r.caducidad);
        const expired = receps.filter((r) => String(r.caducidad).slice(0, 10) < today);
        if (expired.length > 0) {
          const t = `Lotes caducados en almacén (${expired.length})`;
          if (!existingTitles.has(t)) {
            newNcs.push({
              id: `nc_${uid()}`,
              type: 'nc',
              ts: Date.now(),
              fecha: today,
              registradoPor: 'Sistema APPCC',
              titulo: t,
              desc: `Revisar lotes caducados: ${expired.map((e) => `${String(e.producto)} (${String(e.lote)})`).slice(0, 4).join(', ')}`,
              origen: 'Caducidad',
              gravedad: 'Mayor',
              pccPrp: 'PRP_CADUCIDAD',
              severidadScore: 3,
              estado: 'Abierta',
              asignadoA: prev.alertConfig.assignTo || 'Elena Torres',
              autoGenerated: true,
            });
          }
        }
      }

      if (prev.alertConfig.proveedorCert) {
        const badProvs = prev.records.filter(
          (r) => r.type === 'proveedores' && r.caducidad && String(r.caducidad).slice(0, 10) < today,
        );
        if (badProvs.length > 0) {
          const t = `Certificados de proveedor caducados (${badProvs.length})`;
          if (!existingTitles.has(t)) {
            newNcs.push({
              id: `nc_${uid()}`,
              type: 'nc',
              ts: Date.now(),
              fecha: today,
              registradoPor: 'Sistema APPCC',
              titulo: t,
              desc: badProvs.map((p) => String(p.proveedor || p.nombre)).join(', '),
              origen: 'Proveedores',
              gravedad: 'Mayor',
              pccPrp: 'PRP_PROVEEDOR',
              severidadScore: 3,
              estado: 'Abierta',
              asignadoA: prev.alertConfig.assignTo || 'Elena Torres',
              autoGenerated: true,
            });
          }
        }
      }

      createdCount = newNcs.length;
      newNcsCreated = newNcs;
      if (!createdCount) return prev;
      return {
        ...prev,
        records: [...newNcs, ...prev.records],
      };
    });
    if (newNcsCreated.length > 0) {
      void pushOrQueueRecords(newNcsCreated);
    }
    if (createdCount > 0) {
      notify(`Barrido diario: ${createdCount} nueva(s) alerta(s) generada(s)`, 'warn');
    } else {
      notify('Barrido diario completado: sin nuevas incidencias');
    }
    return createdCount;
  }, [notify, persistDb, pushOrQueueRecords]);

  const value = useMemo<AppccContextValue>(
    () => ({
      ready,
      db,
      session,
      activeMod,
      setActiveMod,
      toasts,
      notify,
      dismissToast,
      pinVault,
      unlockPinVaultWithPin,
      loginWithPin,
      loginCalidadFromAuthorizedCloud,
      logout,
      switchSessionInstalacion,
      addRecord,
      updateRecord,
      verifyRecordCalidad,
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
      runDailyAlertCheck,
      prefillTrazabilidad,
      setPrefillTrazabilidad,
      deviceMode,
      setDeviceMode,
      touchMode,
      kioskLockMinutes,
      setKioskLockMinutes,
      cloudStatus,
      isCloudCalidadAuthorized,
      signInCloud,
      signOutCloud,
      flushCloudOutbox,
      getFirebaseIdToken,
    }),
    [
      ready,
      db,
      session,
      activeMod,
      toasts,
      notify,
      dismissToast,
      pinVault,
      unlockPinVaultWithPin,
      loginWithPin,
      loginCalidadFromAuthorizedCloud,
      logout,
      switchSessionInstalacion,
      addRecord,
      updateRecord,
      verifyRecordCalidad,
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
      runDailyAlertCheck,
      prefillTrazabilidad,
      deviceMode,
      setDeviceMode,
      touchMode,
      kioskLockMinutes,
      setKioskLockMinutes,
      cloudStatus,
      isCloudCalidadAuthorized,
      signInCloud,
      signOutCloud,
      flushCloudOutbox,
      getFirebaseIdToken,
    ],
  );

  return <AppccContext.Provider value={value}>{children}</AppccContext.Provider>;
};

export function useAppcc(): AppccContextValue {
  const ctx = useContext(AppccContext);
  if (!ctx) throw new Error('useAppcc debe usarse dentro de AppccProvider');
  return ctx;
}
