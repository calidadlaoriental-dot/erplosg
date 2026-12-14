import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  AlertConfig,
  AppccDatabaseState,
  AppccRecord,
  CleaningFrequency,
  EquipoFrio,
  ErpConfig,
  Instalacion,
  LimitsConfig,
  PinVaultMap,
  Receta,
  RoleId,
  Worker,
} from '../types/appcc';
import { SEED_WORKERS_RAW } from '../data/seed';
import {
  authFs,
  BOOTSTRAP_ADMIN_EMAIL,
  dbFs,
  googleProvider,
  handleFirestoreError,
  OBRADOR_ID,
  OperationType,
} from './firebaseClient';

export interface ObradorInvite {
  email: string;
  obradorId: string;
  role: 'admin' | 'calidad' | 'produccion' | 'logistica' | 'limpieza' | 'tiendas' | 'inspector';
  active: boolean;
  addedBy: string;
}

export interface ObradorMember {
  uid: string;
  obradorId: string;
  displayName: string;
  role: ObradorInvite['role'];
  active: boolean;
}

function cleanId(raw: string, fallbackPrefix = 'id'): string {
  const s = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return s || `${fallbackPrefix}_${Date.now()}`;
}

const FOTO_DATA_RE = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/;

function stripUndefinedDeep(value: unknown, depth = 0, keyName = ''): unknown {
  if (depth > 8) return null;
  if (value === undefined) return null;
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    if (typeof value === 'string') {
      if (keyName === 'fotoData' && FOTO_DATA_RE.test(value) && value.length <= 60_000) {
        return value;
      }
      if (value.length > 4000) return value.slice(0, 4000);
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 100).map((item) => stripUndefinedDeep(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (
        k === '_plainPinOnce' ||
        k === 'demoPinHint' ||
        k === 'odooPassword' ||
        k === 'proxyToken' ||
        k === 'supabaseAnonKey'
      ) {
        continue;
      }
      out[k] = stripUndefinedDeep(v, depth + 1, k);
    }
    return out;
  }
  return String(value);
}

function sanitizeRecordPayload(rec: AppccRecord): Record<string, unknown> {
  const reserved = new Set([
    'id',
    'obradorId',
    'authorUid',
    'type',
    'ts',
    'fecha',
    'instalacionId',
    'estado',
    'verified',
    'createdAt',
    'updatedAt',
  ]);
  const out: Record<string, unknown> = {};
  let count = 0;
  for (const [k, v] of Object.entries(rec)) {
    if (reserved.has(k) || v === undefined) continue;
    if (count >= 48) break;
    out[k] = stripUndefinedDeep(v, 0, k);
    count += 1;
  }
  return out;
}

export function buildFirestoreRecordDoc(rec: AppccRecord, authorUid: string) {
  const recId = cleanId(rec.id, rec.type);
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(rec.fecha || ''))
    ? String(rec.fecha)
    : new Date().toISOString().slice(0, 10);

  return {
    id: recId,
    obradorId: OBRADOR_ID,
    authorUid: cleanId(authorUid, 'uid'),
    type: String(rec.type).slice(0, 40),
    ts: Number(rec.ts) > 0 ? Number(rec.ts) : Date.now(),
    fecha,
    instalacionId: String(rec.instalacionId || 'inst_ventilla').slice(0, 64),
    estado: String(rec.estado || '').slice(0, 40),
    verified: Boolean(rec.verified || rec.firmaCalidadOk),
    payload: sanitizeRecordPayload(rec),
  };
}

export function docToAppccRecord(data: Record<string, unknown>): AppccRecord {
  const payload =
    data.payload && typeof data.payload === 'object' ? (data.payload as Record<string, unknown>) : {};
  return {
    ...payload,
    id: String(data.id),
    type: String(data.type) as AppccRecord['type'],
    ts: Number(data.ts) || Date.now(),
    fecha: String(data.fecha || ''),
    instalacionId: String(data.instalacionId || 'inst_ventilla'),
    estado: data.estado ? String(data.estado) : (payload.estado as string | undefined),
    verified: Boolean(data.verified || payload.verified || payload.firmaCalidadOk),
    registradoPor: String(payload.registradoPor || 'Equipo'),
    _authorUid: typeof data.authorUid === 'string' ? data.authorUid : undefined,
  };
}

export function sanitizeErpConfigForCloud(cfg: ErpConfig): Record<string, unknown> {
  return {
    provider: cfg.provider || 'odoo',
    enabled: Boolean(cfg.enabled),
    baseUrl: String(cfg.baseUrl || '/api/odoo-proxy').slice(0, 240),
    odooDb: String(cfg.odooDb || '').slice(0, 120),
    odooUser: String(cfg.odooUser || '').slice(0, 120),
    cloudMode: cfg.cloudMode || 'hybrid',
    webhookEnabled: Boolean(cfg.webhookEnabled),
    webhookUrl: String(cfg.webhookUrl || '').slice(0, 240),
    webhookEvents: Array.isArray(cfg.webhookEvents) ? cfg.webhookEvents.slice(0, 10) : ['ot_cierre', 'recepcion', 'salidas', 'nc'],
    supabaseSyncEnabled: Boolean(cfg.supabaseSyncEnabled),
    supabaseUrl: String(cfg.supabaseUrl || '').slice(0, 240),
    lastSyncAt: cfg.lastSyncAt || '',
  };
}

export function subscribeFirebaseAuth(cb: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(authFs, cb);
}

export async function signInWithGoogleCloud(): Promise<User> {
  const cred = await signInWithPopup(authFs, googleProvider);
  return cred.user;
}

export async function signOutFirebaseCloud(): Promise<void> {
  await signOut(authFs);
}

export async function ensureObradorAccessAndSeed(
  user: User,
  localDb: AppccDatabaseState,
): Promise<{ authorized: boolean; seeded: boolean; member: ObradorMember | null; reason?: string }> {
  const obradorRef = doc(dbFs, 'obradores', OBRADOR_ID);
  const memberRef = doc(dbFs, 'obradores', OBRADOR_ID, 'members', user.uid);
  const piiRef = doc(dbFs, 'obradores', OBRADOR_ID, 'members', user.uid, 'private', 'pii');
  const isBootstrap =
    Boolean(user.emailVerified) &&
    user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

  let obradorExists = false;
  try {
    const obSnap = await getDoc(obradorRef);
    obradorExists = obSnap.exists();
  } catch (err) {
    if (!isBootstrap) {
      return {
        authorized: false,
        seeded: false,
        member: null,
        reason: `Tu cuenta (${user.email || 'sin correo'}) aún no está autorizada en el obrador. Solicita acceso a Calidad (${BOOTSTRAP_ADMIN_EMAIL}).`,
      };
    }
    handleFirestoreError(err, OperationType.GET, `obradores/${OBRADOR_ID}`);
  }

  let seeded = false;

  if (!obradorExists) {
    if (!isBootstrap) {
      return {
        authorized: false,
        seeded: false,
        member: null,
        reason: `El espacio en la nube debe ser inicializado primero por ${BOOTSTRAP_ADMIN_EMAIL}.`,
      };
    }

    try {
      await setDoc(obradorRef, {
        id: OBRADOR_ID,
        name: 'Obrador Ventilla — Pastelería La Oriental Sin Gluten',
        ownerId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const memberDoc = {
        uid: user.uid,
        obradorId: OBRADOR_ID,
        displayName: String(user.displayName || 'Resp. Calidad').slice(0, 120),
        role: 'admin' as const,
        active: true,
        addedBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(memberRef, memberDoc);
      await setDoc(piiRef, {
        uid: user.uid,
        email: String(user.email || BOOTSTRAP_ADMIN_EMAIL).slice(0, 160),
        updatedAt: serverTimestamp(),
      });

      // Seed initial catalogs & records in safe batches
      const batch = writeBatch(dbFs);
      const settingsPayloads: [string, Record<string, unknown>][] = [
        ['instalaciones', { items: stripUndefinedDeep(localDb.instalaciones) }],
        ['equipos', { items: stripUndefinedDeep(localDb.equipos) }],
        [
          'zonas',
          {
            map: stripUndefinedDeep(localDb.zonasByInst),
            schedules: stripUndefinedDeep(localDb.zonasScheduleByInst || {}),
          },
        ],
        ['limits', stripUndefinedDeep(localDb.limits) as Record<string, unknown>],
        ['alerts', stripUndefinedDeep(localDb.alertConfig) as Record<string, unknown>],
        ['erp', sanitizeErpConfigForCloud(localDb.erpConfig)],
      ];
      for (const [settingId, data] of settingsPayloads) {
        batch.set(doc(dbFs, 'obradores', OBRADOR_ID, 'settings', settingId), {
          id: settingId,
          obradorId: OBRADOR_ID,
          authorUid: user.uid,
          data,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const r of localDb.recetas) {
        const rid = cleanId(r.id, 'rec');
        batch.set(doc(dbFs, 'obradores', OBRADOR_ID, 'recetas', rid), {
          id: rid,
          obradorId: OBRADOR_ID,
          authorUid: user.uid,
          producto: String(r.producto).slice(0, 140),
          siglas: String(r.siglas || 'REC').slice(0, 16),
          activo: r.activo !== false,
          origenErp: r.origenErp || 'manual',
          payload: {
            pesoUnitarioG: r.pesoUnitarioG ?? null,
            notas: String(r.notas || '').slice(0, 500),
            alergenos: Array.isArray(r.alergenos) ? r.alergenos.slice(0, 20) : [],
            ingredientes: stripUndefinedDeep(r.ingredientes),
          },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const w of localDb.workers) {
        const wid = cleanId(w.id, 'w');
        batch.set(doc(dbFs, 'obradores', OBRADOR_ID, 'workers', wid), {
          id: wid,
          obradorId: OBRADOR_ID,
          authorUid: user.uid,
          nombre: String(w.nombre).slice(0, 120),
          pinHash: String(w.pinHash).slice(0, 160),
          activo: w.activo !== false,
          deptos: (w.deptos.length ? w.deptos : ['produccion']).slice(0, 10),
          instalacionId: String(w.instalacionId || 'inst_ventilla').slice(0, 64),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        const seedPin = SEED_WORKERS_RAW.find((s) => s.id === w.id)?.pin;
        if (seedPin && /^\d{4,6}$/.test(seedPin)) {
          batch.set(doc(dbFs, 'obradores', OBRADOR_ID, 'pin_vault', wid), {
            workerId: wid,
            obradorId: OBRADOR_ID,
            pin: seedPin,
            updatedBy: user.uid,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();

      // Seed initial records in chunks of 25
      const initialRecs = localDb.records.slice(0, 100);
      for (let i = 0; i < initialRecs.length; i += 25) {
        const recBatch = writeBatch(dbFs);
        for (const rec of initialRecs.slice(i, i + 25)) {
          const docData = buildFirestoreRecordDoc(rec, user.uid);
          recBatch.set(doc(dbFs, 'obradores', OBRADOR_ID, 'records', docData.id), {
            ...docData,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await recBatch.commit();
      }

      seeded = true;
      return { authorized: true, seeded, member: memberDoc };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `obradores/${OBRADOR_ID}`);
    }
  }

  // Obrador exists -> verify or claim member document
  try {
    const mSnap = await getDoc(memberRef);
    if (mSnap.exists()) {
      const mData = mSnap.data() as ObradorMember;
      if (!mData.active && !isBootstrap) {
        return {
          authorized: false,
          seeded: false,
          member: null,
          reason: 'Este terminal o cuenta ha sido desactivado por Calidad/Dirección.',
        };
      }
      return { authorized: true, seeded: false, member: mData };
    }

    if (isBootstrap) {
      const memberDoc = {
        uid: user.uid,
        obradorId: OBRADOR_ID,
        displayName: String(user.displayName || 'Resp. Calidad').slice(0, 120),
        role: 'admin' as const,
        active: true,
        addedBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(memberRef, memberDoc);
      await setDoc(piiRef, {
        uid: user.uid,
        email: String(user.email || BOOTSTRAP_ADMIN_EMAIL).slice(0, 160),
        updatedAt: serverTimestamp(),
      });
      return { authorized: true, seeded: false, member: memberDoc };
    }

    // Check email invite for additional devices/terminals
    const emailLower = (user.email || '').trim().toLowerCase();
    if (emailLower) {
      const inviteRef = doc(dbFs, 'obradores', OBRADOR_ID, 'invites', emailLower);
      const invSnap = await getDoc(inviteRef);
      if (invSnap.exists() && invSnap.data()?.active === true) {
        const invRole = (invSnap.data()?.role || 'produccion') as ObradorInvite['role'];
        const memberDoc = {
          uid: user.uid,
          obradorId: OBRADOR_ID,
          displayName: String(user.displayName || emailLower).slice(0, 120),
          role: invRole,
          active: true,
          addedBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(memberRef, memberDoc);
        await setDoc(piiRef, {
          uid: user.uid,
          email: emailLower.slice(0, 160),
          updatedAt: serverTimestamp(),
        });
        return { authorized: true, seeded: false, member: memberDoc };
      }
    }

    return {
      authorized: false,
      seeded: false,
      member: null,
      reason: `Cuenta (${user.email || 'Google'}) no autorizada. Pide a ${BOOTSTRAP_ADMIN_EMAIL} que añada este correo en Nube y API ERP.`,
    };
  } catch (err) {
    if (!isBootstrap) {
      return {
        authorized: false,
        seeded: false,
        member: null,
        reason: `Sin acceso autorizado al obrador (${user.email || 'Google'}).`,
      };
    }
    handleFirestoreError(err, OperationType.GET, `obradores/${OBRADOR_ID}/members/${user.uid}`);
  }
}

export function subscribeObradorRecords(
  onData: (records: AppccRecord[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = `obradores/${OBRADOR_ID}/records`;
  const q = query(collection(dbFs, 'obradores', OBRADOR_ID, 'records'), orderBy('ts', 'desc'), limit(350));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => docToAppccRecord(d.data() as Record<string, unknown>));
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribeObradorSettings(
  onData: (settings: {
    instalaciones?: Instalacion[];
    equipos?: EquipoFrio[];
    zonasByInst?: Record<string, string[]>;
    zonasScheduleByInst?: Record<string, Record<string, CleaningFrequency>>;
    limits?: LimitsConfig;
    alertConfig?: AlertConfig;
    erpConfig?: Partial<ErpConfig>;
  }) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = `obradores/${OBRADOR_ID}/settings`;
  const q = query(collection(dbFs, 'obradores', OBRADOR_ID, 'settings'), limit(15));
  return onSnapshot(
    q,
    (snap) => {
      const next: {
        instalaciones?: Instalacion[];
        equipos?: EquipoFrio[];
        zonasByInst?: Record<string, string[]>;
        zonasScheduleByInst?: Record<string, Record<string, CleaningFrequency>>;
        limits?: LimitsConfig;
        alertConfig?: AlertConfig;
        erpConfig?: Partial<ErpConfig>;
      } = {};
      for (const d of snap.docs) {
        const raw = d.data() as { id?: string; data?: Record<string, unknown> };
        const payload = raw.data || {};
        if (d.id === 'instalaciones' && Array.isArray(payload.items)) {
          next.instalaciones = payload.items as Instalacion[];
        } else if (d.id === 'equipos' && Array.isArray(payload.items)) {
          next.equipos = payload.items as EquipoFrio[];
        } else if (d.id === 'zonas') {
          if (payload.map && typeof payload.map === 'object') {
            next.zonasByInst = payload.map as Record<string, string[]>;
          }
          if (payload.schedules && typeof payload.schedules === 'object') {
            next.zonasScheduleByInst = payload.schedules as Record<string, Record<string, CleaningFrequency>>;
          }
        } else if (d.id === 'limits') {
          next.limits = payload as unknown as LimitsConfig;
        } else if (d.id === 'alerts') {
          next.alertConfig = payload as unknown as AlertConfig;
        } else if (d.id === 'erp') {
          next.erpConfig = payload as Partial<ErpConfig>;
        }
      }
      onData(next);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribeObradorRecetas(
  onData: (recetas: Receta[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = `obradores/${OBRADOR_ID}/recetas`;
  const q = query(collection(dbFs, 'obradores', OBRADOR_ID, 'recetas'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const list: Receta[] = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        const payload = (raw.payload && typeof raw.payload === 'object' ? raw.payload : {}) as Record<string, unknown>;
        return {
          id: String(raw.id || d.id),
          producto: String(raw.producto || ''),
          siglas: String(raw.siglas || ''),
          activo: raw.activo !== false,
          origenErp: (raw.origenErp as Receta['origenErp']) || 'manual',
          pesoUnitarioG: payload.pesoUnitarioG != null ? Number(payload.pesoUnitarioG) : undefined,
          notas: payload.notas ? String(payload.notas) : '',
          alergenos: Array.isArray(payload.alergenos) ? (payload.alergenos as string[]) : [],
          ingredientes: Array.isArray(payload.ingredientes) ? (payload.ingredientes as Receta['ingredientes']) : [],
        };
      });
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribeObradorWorkers(
  onData: (workers: Worker[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = `obradores/${OBRADOR_ID}/workers`;
  const q = query(collection(dbFs, 'obradores', OBRADOR_ID, 'workers'), limit(120));
  return onSnapshot(
    q,
    (snap) => {
      const list: Worker[] = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        return {
          id: String(raw.id || d.id),
          nombre: String(raw.nombre || ''),
          pinHash: String(raw.pinHash || ''),
          activo: raw.activo !== false,
          deptos: Array.isArray(raw.deptos) ? (raw.deptos as RoleId[]) : ['produccion'],
          instalacionId: raw.instalacionId ? String(raw.instalacionId) : null,
        };
      });
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function upsertRecordsToFirestore(recs: AppccRecord[], authorUid: string): Promise<void> {
  if (!recs.length) return;
  const path = `obradores/${OBRADOR_ID}/records`;
  try {
    for (let i = 0; i < recs.length; i += 25) {
      const batch = writeBatch(dbFs);
      for (const rec of recs.slice(i, i + 25)) {
        const docData = buildFirestoreRecordDoc(rec, authorUid);
        const ref = doc(dbFs, 'obradores', OBRADOR_ID, 'records', docData.id);
        batch.set(ref, {
          ...docData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateRecordInFirestore(
  rec: AppccRecord,
  mode: 'estado' | 'verified' | 'admin',
): Promise<void> {
  const recId = cleanId(rec.id, rec.type);
  const path = `obradores/${OBRADOR_ID}/records/${recId}`;
  const ref = doc(dbFs, 'obradores', OBRADOR_ID, 'records', recId);
  try {
    const payload = sanitizeRecordPayload(rec);
    if (mode === 'verified') {
      await updateDoc(ref, {
        verified: Boolean(rec.verified || rec.firmaCalidadOk),
        payload,
        updatedAt: serverTimestamp(),
      });
    } else if (mode === 'estado') {
      await updateDoc(ref, {
        estado: String(rec.estado || '').slice(0, 40),
        payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        instalacionId: String(rec.instalacionId || 'inst_ventilla').slice(0, 64),
        fecha: /^\d{4}-\d{2}-\d{2}$/.test(String(rec.fecha || ''))
          ? String(rec.fecha)
          : new Date().toISOString().slice(0, 10),
        estado: String(rec.estado || '').slice(0, 40),
        verified: Boolean(rec.verified || rec.firmaCalidadOk),
        payload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveSettingToFirestore(
  settingId: 'instalaciones' | 'equipos' | 'zonas' | 'limits' | 'alerts' | 'erp',
  data: Record<string, unknown>,
  authorUid: string,
): Promise<void> {
  const path = `obradores/${OBRADOR_ID}/settings/${settingId}`;
  const ref = doc(dbFs, 'obradores', OBRADOR_ID, 'settings', settingId);
  try {
    const snap = await getDoc(ref);
    const cleaned = stripUndefinedDeep(data) as Record<string, unknown>;
    if (snap.exists()) {
      await updateDoc(ref, {
        data: cleaned,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: settingId,
        obradorId: OBRADOR_ID,
        authorUid: cleanId(authorUid, 'uid'),
        data: cleaned,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveRecetaToFirestore(receta: Receta, authorUid: string): Promise<void> {
  const rid = cleanId(receta.id, 'rec');
  const path = `obradores/${OBRADOR_ID}/recetas/${rid}`;
  const ref = doc(dbFs, 'obradores', OBRADOR_ID, 'recetas', rid);
  try {
    const snap = await getDoc(ref);
    const origen = receta.origenErp === 'odoo' || receta.origenErp === 'rest_api' ? receta.origenErp : 'manual';
    const payload = {
      pesoUnitarioG: receta.pesoUnitarioG ?? null,
      notas: String(receta.notas || '').slice(0, 500),
      alergenos: Array.isArray(receta.alergenos) ? receta.alergenos.slice(0, 20) : [],
      ingredientes: stripUndefinedDeep(receta.ingredientes),
    };
    if (snap.exists()) {
      await updateDoc(ref, {
        producto: String(receta.producto).slice(0, 140),
        siglas: String(receta.siglas || 'REC').slice(0, 16),
        activo: receta.activo !== false,
        origenErp: origen,
        payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: rid,
        obradorId: OBRADOR_ID,
        authorUid: cleanId(authorUid, 'uid'),
        producto: String(receta.producto).slice(0, 140),
        siglas: String(receta.siglas || 'REC').slice(0, 16),
        activo: receta.activo !== false,
        origenErp: origen,
        payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteRecetaFromFirestore(recetaId: string): Promise<void> {
  const rid = cleanId(recetaId, 'rec');
  const path = `obradores/${OBRADOR_ID}/recetas/${rid}`;
  try {
    await deleteDoc(doc(dbFs, 'obradores', OBRADOR_ID, 'recetas', rid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveWorkerToFirestore(worker: Worker, authorUid: string): Promise<void> {
  const wid = cleanId(worker.id, 'w');
  const path = `obradores/${OBRADOR_ID}/workers/${wid}`;
  const ref = doc(dbFs, 'obradores', OBRADOR_ID, 'workers', wid);
  try {
    const snap = await getDoc(ref);
    const deptos = (worker.deptos.length ? worker.deptos : ['produccion']).slice(0, 10);
    if (snap.exists()) {
      await updateDoc(ref, {
        nombre: String(worker.nombre).slice(0, 120),
        pinHash: String(worker.pinHash).slice(0, 160),
        activo: worker.activo !== false,
        deptos,
        instalacionId: String(worker.instalacionId || 'inst_ventilla').slice(0, 64),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: wid,
        obradorId: OBRADOR_ID,
        authorUid: cleanId(authorUid, 'uid'),
        nombre: String(worker.nombre).slice(0, 120),
        pinHash: String(worker.pinHash).slice(0, 160),
        activo: worker.activo !== false,
        deptos,
        instalacionId: String(worker.instalacionId || 'inst_ventilla').slice(0, 64),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeCalidadPinVault(
  onData: (vault: PinVaultMap) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = `obradores/${OBRADOR_ID}/pin_vault`;
  const q = query(collection(dbFs, 'obradores', OBRADOR_ID, 'pin_vault'), limit(120));
  return onSnapshot(
    q,
    (snap) => {
      const next: PinVaultMap = {};
      for (const d of snap.docs) {
        const raw = d.data() as { workerId?: unknown; pin?: unknown };
        const wid = String(raw.workerId || d.id);
        const pin = String(raw.pin || '').trim();
        if (/^\d{4,6}$/.test(pin)) {
          next[wid] = pin;
        }
      }
      onData(next);
    },
    (err) => {
      if (onError) onError(err instanceof Error ? err : new Error(String(err)));
    },
  );
}

export async function savePinToCalidadVaultFirestore(
  workerId: string,
  pin: string,
  calidadUid: string,
): Promise<void> {
  const cleanPin = String(pin || '').trim();
  if (!/^\d{4,6}$/.test(cleanPin)) return;
  const wid = cleanId(workerId, 'w');
  const path = `obradores/${OBRADOR_ID}/pin_vault/${wid}`;
  try {
    await setDoc(doc(dbFs, 'obradores', OBRADOR_ID, 'pin_vault', wid), {
      workerId: wid,
      obradorId: OBRADOR_ID,
      pin: cleanPin,
      updatedBy: cleanId(calidadUid, 'uid'),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listInvitesInFirestore(): Promise<ObradorInvite[]> {
  const path = `obradores/${OBRADOR_ID}/invites`;
  try {
    const snap = await getDocs(query(collection(dbFs, 'obradores', OBRADOR_ID, 'invites'), limit(50)));
    return snap.docs.map((d) => d.data() as ObradorInvite);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function inviteTerminalEmailInFirestore(
  email: string,
  role: ObradorInvite['role'],
  adminUid: string,
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(cleanEmail)) {
    throw new Error('Introduce un correo Google válido.');
  }
  const path = `obradores/${OBRADOR_ID}/invites/${cleanEmail}`;
  const ref = doc(dbFs, 'obradores', OBRADOR_ID, 'invites', cleanEmail);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        role,
        active: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        email: cleanEmail,
        obradorId: OBRADOR_ID,
        role,
        active: true,
        addedBy: cleanId(adminUid, 'uid'),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function revokeInviteInFirestore(email: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  const path = `obradores/${OBRADOR_ID}/invites/${cleanEmail}`;
  try {
    await deleteDoc(doc(dbFs, 'obradores', OBRADOR_ID, 'invites', cleanEmail));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
