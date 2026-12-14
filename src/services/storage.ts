import {
  AppccDatabaseState,
  AppccRecord,
  PinVaultMap,
  RecordType,
  SessionState,
  Worker,
} from '../types/appcc';
import {
  buildInitialRecords,
  INITIAL_DB_STATE,
  SEED_WORKERS_RAW,
  TYPE_LABELS,
} from '../data/seed';
import { hashPin, todayStr } from './domain';

const STORAGE_KEY = 'appcc_ventilla_react_db_v1';
const SESSION_KEY = 'appcc_ventilla_react_session_v1';
const CALIDAD_VAULT_KEY = 'appcc_calidad_pin_vault_v1';

interface EncryptedVaultPayload {
  v: 1;
  salt: string;
  iv: string;
  ct: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveVaultAesKey(calidadPin: string, salt: Uint8Array): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(`calidad_vault|${calidadPin.trim()}`),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function saveEncryptedCalidadVault(vault: PinVaultMap, calidadPin: string): Promise<void> {
  const cleanPin = String(calidadPin || '').trim();
  if (!/^\d{4,6}$/.test(cleanPin)) return;
  try {
    const salt = new Uint8Array(16);
    const iv = new Uint8Array(12);
    crypto.getRandomValues(salt);
    crypto.getRandomValues(iv);
    const key = await deriveVaultAesKey(cleanPin, salt);
    const plaintext = new TextEncoder().encode(JSON.stringify(vault));
    const ctBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
    const payload: EncryptedVaultPayload = {
      v: 1,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(ctBuf)),
    };
    localStorage.setItem(CALIDAD_VAULT_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export async function unlockEncryptedCalidadVault(calidadPin: string): Promise<PinVaultMap | null> {
  const cleanPin = String(calidadPin || '').trim();
  if (!/^\d{4,6}$/.test(cleanPin)) return null;
  try {
    const raw = localStorage.getItem(CALIDAD_VAULT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EncryptedVaultPayload;
    if (!parsed || parsed.v !== 1 || !parsed.salt || !parsed.iv || !parsed.ct) return null;
    const salt = base64ToBytes(parsed.salt);
    const iv = base64ToBytes(parsed.iv);
    const ct = base64ToBytes(parsed.ct);
    const key = await deriveVaultAesKey(cleanPin, salt);
    const ptBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      ct as unknown as BufferSource,
    );
    const obj = JSON.parse(new TextDecoder().decode(ptBuf)) as Record<string, unknown>;
    const out: PinVaultMap = {};
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string' && /^\d{4,6}$/.test(v)) out[k] = v;
    }
    return out;
  } catch {
    return null;
  }
}

export function buildSeededPinVaultMap(): PinVaultMap {
  const map: PinVaultMap = {};
  for (const w of SEED_WORKERS_RAW) {
    map[w.id] = w.pin;
  }
  return map;
}

export function sanitizeDatabaseForLocalStorage(db: AppccDatabaseState): AppccDatabaseState {
  return {
    ...db,
    workers: db.workers.map((w) => ({
      id: w.id,
      nombre: w.nombre,
      deptos: w.deptos,
      instalacionId: w.instalacionId ?? null,
      pinHash: w.pinHash,
      activo: w.activo !== false,
      createdAt: w.createdAt,
      updatedAt: w.updatedAt,
    })),
    erpConfig: {
      ...db.erpConfig,
      odooPassword: '',
      proxyToken: '',
      supabaseAnonKey: '',
    },
  };
}

export function sanitizeDatabaseForBackupExport(db: AppccDatabaseState): Record<string, unknown> {
  const clean = sanitizeDatabaseForLocalStorage(db);
  return {
    ...clean,
    exportedAt: new Date().toISOString(),
    schemaVersion: 2,
    erpConfig: {
      ...clean.erpConfig,
      odooPassword: '',
      proxyToken: '',
      supabaseAnonKey: '',
    },
    workers: clean.workers.map((w) => ({
      id: w.id,
      nombre: w.nombre,
      deptos: w.deptos,
      instalacionId: w.instalacionId ?? null,
      pinHash: w.pinHash,
      activo: w.activo !== false,
      createdAt: w.createdAt,
      updatedAt: w.updatedAt,
    })),
  };
}

export async function loadInitialDatabase(): Promise<AppccDatabaseState> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppccDatabaseState>;
      if (parsed && Array.isArray(parsed.instalaciones) && Array.isArray(parsed.workers)) {
        // Strip any legacy plaintext demoPinHint or stored ERP secrets if migrating from older build
        const sanitizedWorkers: Worker[] = parsed.workers.map((w) => ({
          id: w.id,
          nombre: w.nombre,
          deptos: w.deptos,
          instalacionId: w.instalacionId ?? null,
          pinHash: w.pinHash,
          activo: w.activo !== false,
          createdAt: w.createdAt,
          updatedAt: w.updatedAt,
        }));
        const loaded: AppccDatabaseState = {
          instalaciones: parsed.instalaciones,
          equipos: parsed.equipos ?? INITIAL_DB_STATE.equipos,
          zonasByInst: parsed.zonasByInst ?? INITIAL_DB_STATE.zonasByInst,
          zonasScheduleByInst: parsed.zonasScheduleByInst ?? INITIAL_DB_STATE.zonasScheduleByInst,
          recetas: parsed.recetas ?? INITIAL_DB_STATE.recetas,
          limits: parsed.limits ?? INITIAL_DB_STATE.limits,
          alertConfig: parsed.alertConfig ?? INITIAL_DB_STATE.alertConfig,
          erpConfig: {
            ...(parsed.erpConfig ?? INITIAL_DB_STATE.erpConfig),
            odooPassword: '',
            proxyToken: '',
            supabaseAnonKey: '',
          },
          workers: sanitizedWorkers,
          records: Array.isArray(parsed.records) ? parsed.records : [],
        };
        saveDatabase(loaded);
        return loaded;
      }
    }
  } catch {
    // fallback to seed
  }

  const workers: Worker[] = await Promise.all(
    SEED_WORKERS_RAW.map(async (w) => ({
      id: w.id,
      nombre: w.nombre,
      deptos: w.deptos,
      instalacionId: w.instalacionId,
      pinHash: await hashPin(w.pin),
      activo: true,
      createdAt: new Date().toISOString(),
    })),
  );

  // Seal initial PINs in encrypted Calidad-only local vault (never stored in plaintext)
  const calidadSeed = SEED_WORKERS_RAW.find((w) => w.deptos.includes('resp_calidad'));
  if (calidadSeed && !localStorage.getItem(CALIDAD_VAULT_KEY)) {
    await saveEncryptedCalidadVault(buildSeededPinVaultMap(), calidadSeed.pin);
  }

  const db: AppccDatabaseState = {
    ...INITIAL_DB_STATE,
    workers,
    records: buildInitialRecords(),
  };
  saveDatabase(db);
  return db;
}

export function saveDatabase(db: AppccDatabaseState): void {
  try {
    const clean = sanitizeDatabaseForLocalStorage(db);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore quota errors
  }
}

export function loadSavedSession(): SessionState | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as SessionState) : null;
  } catch {
    return null;
  }
}

export function saveSession(session: SessionState | null): void {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function neutralizeCsvCell(val: unknown): string {
  const raw = String(val ?? '').replace(/\r?\n/g, ' ');
  // Prevent CSV formula injection while preserving valid negative decimal numbers like -18.4 or -18.4 °C
  const isNegativeNumeric = /^-\d+([.,]\d+)?(\s*°C|\s*kg|\s*ud|\s*%)?$/i.test(raw.trim());
  const safe =
    /^[=+\-@\t\r]/.test(raw) && !isNegativeNumeric
      ? `'${raw}`
      : raw;
  if (safe.includes(';') || safe.includes('"') || safe.includes(',')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportRecordsCsv(records: AppccRecord[], filterType?: RecordType | 'all', fromDate?: string, toDate?: string) {
  const rows = records.filter((r) => {
    if (filterType && filterType !== 'all' && r.type !== filterType) return false;
    if (fromDate && r.fecha < fromDate) return false;
    if (toDate && r.fecha > toDate) return false;
    return true;
  });

  const headers = [
    'ID',
    'Tipo',
    'Fecha',
    'Hora',
    'Instalación',
    'Detalle / Punto / Producto',
    'Valor / Cantidad',
    'Resultado / Estado',
    'Lote',
    'Registrado por',
    '1ª Firma Operario',
    '2ª Firma Calidad',
    'Observaciones',
  ];

  const lines = [headers.join(';')];
  for (const r of rows) {
    const detail = r.punto || r.zona || r.producto || r.materia || r.titulo || r.proveedor || r.area || '—';
    const val =
      r.valor != null
        ? `${r.valor} °C`
        : r.cantidadReal != null
          ? `${r.cantidadReal} ${r.ud || ''}`
          : r.cantidad != null
            ? `${r.cantidad} ${r.ud || ''}`
            : r.kg != null
              ? `${r.kg} kg`
              : '—';
    const status = r.conforme || r.resultado || r.ok || r.estado || r.dictamen || r.hallazgo || '—';
    lines.push(
      [
        r.id,
        TYPE_LABELS[r.type] || r.type,
        r.fecha,
        r.hora || '',
        r.instalacionName || r.instalacionId || '',
        detail,
        val,
        status,
        r.lote || r.loteProducto || '',
        r.registradoPor || '',
        r.firmadoPor || '',
        r.firmaCalidadPor || r.verifiedBy || '',
        r.obs || r.desc || r.notas || r.msg || '',
      ]
        .map(neutralizeCsvCell)
        .join(';'),
    );
  }

  const label = filterType && filterType !== 'all' ? filterType : 'completo';
  downloadTextFile(`appcc_ventilla_${label}_${todayStr()}.csv`, '\uFEFF' + lines.join('\n'), 'text/csv;charset=utf-8');
  return rows.length;
}

export async function pushRecordToSupabaseOptional(
  rec: AppccRecord,
  supabaseUrl: string,
  anonKey: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!supabaseUrl || !anonKey) return { ok: false, error: 'Falta URL o Anon Key de Supabase' };
  try {
    const endpoint = `${supabaseUrl.replace(/\/$/, '')}/rest/v1/registros`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        point_id: rec.type,
        ts: rec.ts,
        payload: rec,
        instalacion_id: rec.instalacionId || null,
      }),
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function compressImageToDataUrl(
  file: File,
  maxDim = 640,
  initialQuality = 0.72,
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecciona un archivo de imagen válido.');
  }

  const bitmapOrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Error leyendo archivo de imagen.'));
    reader.readAsDataURL(file);
  });

  const srcW = bitmapOrImg.naturalWidth || bitmapOrImg.width || maxDim;
  const srcH = bitmapOrImg.naturalHeight || bitmapOrImg.height || maxDim;
  const ratio = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * ratio));
  const h = Math.max(1, Math.round(srcH * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas no disponible para comprimir la foto.');
  ctx.drawImage(bitmapOrImg, 0, 0, w, h);

  let q = initialQuality;
  let dataUrl = canvas.toDataURL('image/jpeg', q);
  while (dataUrl.length > 48_000 && q > 0.25) {
    q = Math.max(0.25, q - 0.12);
    dataUrl = canvas.toDataURL('image/jpeg', q);
  }
  if (dataUrl.length > 58_000) {
    const smallCanvas = document.createElement('canvas');
    smallCanvas.width = Math.max(1, Math.round(w * 0.65));
    smallCanvas.height = Math.max(1, Math.round(h * 0.65));
    const sCtx = smallCanvas.getContext('2d');
    if (sCtx) {
      sCtx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
      dataUrl = smallCanvas.toDataURL('image/jpeg', 0.55);
    }
  }
  return dataUrl;
}
