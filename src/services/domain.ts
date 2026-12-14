import {
  AlertConfig,
  AppccRecord,
  CalibrationFrequency,
  CleaningFrequency,
  EquipoFrio,
  ExpiryRow,
  FifoPlan,
  FifoPlanLine,
  FifoValidation,
  LimitsConfig,
  LotSearchResult,
  ModuleId,
  Receta,
  RecordType,
  RoleId,
  SessionState,
  StockSummaryRow,
  Worker,
} from '../types/appcc';

export const LEGACY_SHARED_PIN_SALT = 'LaOrientalAPPCC_v1_Ventilla';
const PBKDF2_PREFIX = 'pbkdf2$v1$';
const PBKDF2_ITERATIONS = 100_000;

export function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function nowTimeStr(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function fmtDateTime(val?: string | number | null): string {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 16).replace('T', ' ');
  return d.toLocaleString('es-ES', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function legacySha256Pin(pin: string, salt = LEGACY_SHARED_PIN_SALT): Promise<string> {
  const enc = new TextEncoder().encode(`${salt}|${String(pin).trim()}`);
  const buf = await crypto.subtle.digest('SHA-256', enc);
  return bytesToHex(new Uint8Array(buf));
}

async function derivePbkdf2Hex(pin: string, saltBytes: Uint8Array): Promise<string> {
  const rawKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(pin).trim()),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes as unknown as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    rawKey,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

export async function hashPin(pin: string): Promise<string> {
  const clean = String(pin).trim();
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const derivedHex = await derivePbkdf2Hex(clean, salt);
  return `${PBKDF2_PREFIX}${bytesToHex(salt)}$${derivedHex}`;
}

export async function verifyPinHash(pin: string, storedHash: string): Promise<boolean> {
  const cleanPin = String(pin || '').trim();
  const stored = String(storedHash || '').trim();
  if (!cleanPin || !stored) return false;

  if (stored.startsWith(PBKDF2_PREFIX)) {
    const rest = stored.slice(PBKDF2_PREFIX.length);
    const [saltHex, hashHex] = rest.split('$');
    if (!saltHex || !hashHex || saltHex.length !== 32 || hashHex.length !== 64) return false;
    const derived = await derivePbkdf2Hex(cleanPin, hexToBytes(saltHex));
    return timingSafeHexEqual(derived, hashHex);
  }

  // Backward-compatible verification for legacy unsalted/static-salt SHA-256 hashes
  const legacyHex = await legacySha256Pin(cleanPin);
  return timingSafeHexEqual(legacyHex, stored);
}

export function isTrivialPin(pin: string): boolean {
  const clean = String(pin || '').trim();
  if (!/^\d{4,6}$/.test(clean)) return true;
  if (/^(\d)\1+$/.test(clean)) return true;
  const asc = '0123456789';
  const desc = '9876543210';
  return asc.includes(clean) || desc.includes(clean);
}

export function makeSiglas(nombre: string): string {
  const clean = String(nombre || '').trim();
  if (!clean) return '';
  const stop = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'en', 'a', 'un', 'una', 'con', 'sin']);
  const words = clean
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  let parts = words.filter((w) => !(stop.has(w.toLowerCase()) && words.length > 1));
  if (!parts.length) parts = words;
  if (parts.length === 1) return parts[0].slice(0, 4).toUpperCase();
  let sig = '';
  for (const w of parts) {
    if (sig.length >= 6) break;
    sig += w.charAt(0).toUpperCase();
  }
  if (sig.length < 3 && parts[0].length > 1) {
    sig = `${parts[0].slice(0, 2)}${parts[1]?.charAt(0) ?? ''}`.toUpperCase();
  }
  return sig.slice(0, 8);
}

export function makeLote(siglasOrProduct?: string): string {
  const now = new Date();
  const y = String(now.getFullYear()).slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  let prefix = 'LOTE';
  if (siglasOrProduct) {
    const s = String(siglasOrProduct).trim();
    if (s.length <= 8 && /^[A-Z0-9]+$/i.test(s)) prefix = s.toUpperCase();
    else prefix = makeSiglas(s) || 'LOTE';
  }
  const rnd = String(Math.floor(Math.random() * 90) + 10);
  return `${prefix}-${y}${m}${d}-${hh}${mm}${rnd}`;
}

export const RolePolicy = {
  isCalidad(s?: SessionState | null): boolean {
    return Boolean(s && (s.id === 'resp_calidad' || s.id === 'direccion'));
  },
  canViewPins(s?: SessionState | null): boolean {
    return Boolean(s && s.id === 'resp_calidad');
  },
  canCreateOt(s?: SessionState | null): boolean {
    return Boolean(s && (s.id === 'resp_produccion' || s.id === 'direccion'));
  },
  canCloseOt(s?: SessionState | null): boolean {
    return Boolean(s && (s.id === 'produccion' || s.id === 'resp_produccion' || s.id === 'direccion'));
  },
  canVerifyAppcc(s?: SessionState | null): boolean {
    return Boolean(s && (s.id === 'resp_calidad' || s.id === 'direccion'));
  },
  canAmendRecords(s?: SessionState | null): boolean {
    return Boolean(s && (s.id === 'resp_calidad' || s.id === 'direccion'));
  },
  canManageCatalog(s?: SessionState | null): boolean {
    return Boolean(s && (s.id === 'resp_calidad' || s.id === 'direccion'));
  },
  isReadOnlyForModule(mod: ModuleId, s?: SessionState | null): boolean {
    if (!s) return true;
    if (s.id === 'inspector') return true;
    if (s.id === 'resp_calidad' && (mod === 'temperaturas' || mod === 'limpieza')) return true;
    if (s.id === 'resp_produccion') {
      return mod !== 'ot' && mod !== 'stock_min' && mod !== 'stock_seg';
    }
    return false;
  },
};

export function normProductKey(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function isCommercialName(name: string): boolean {
  const low = normProductKey(name);
  if (!low) return true;
  if (/(^|\s)(caja|cajas|bandeja|bandejas|estuche|lata|tarro|bolsa|saco|botella|brik|tetra|lote\s+regalo|cesta)\b/.test(low)) {
    return true;
  }
  return /\b(envase|embalaje|etiqueta|servilleta|papel|bolsita)\b/.test(low);
}

export function scaleRecipe(receta: Receta, kgMasa: number) {
  const ingList = receta.ingredientes || [];
  const base = ingList.reduce((acc, i) => acc + (Number(i.cantidadTeorica) || 0), 0);
  if (base <= 0 || kgMasa <= 0) {
    return ingList.map((i) => ({
      nombre: i.nombre,
      cantidadTeorica: Number(i.cantidadTeorica) || 0,
      cantidadEscalada: 0,
      factor: 0,
      baseKg: base,
    }));
  }
  const factor = kgMasa / base;
  return ingList.map((i) => ({
    nombre: i.nombre,
    cantidadTeorica: Math.round((Number(i.cantidadTeorica) || 0) * 1000) / 1000,
    cantidadEscalada: Math.round((Number(i.cantidadTeorica) || 0) * factor * 1000) / 1000,
    factor,
    baseKg: base,
  }));
}

export function unitsFromKg(receta: Receta, kgMasa: number): number | null {
  const g = Number(receta.pesoUnitarioG);
  if (!g || g <= 0 || !kgMasa || kgMasa <= 0) return null;
  return Math.round((kgMasa * 1000) / g);
}

export function defaultLimitsForEquipoTipo(tipo: string): { min: number; max: number; patron: string } {
  const t = String(tipo || '').toLowerCase();
  if (t.includes('negativ')) return { min: -30, max: -15, patron: 'Sonda negativa -18 °C' };
  if (t.includes('ultra')) return { min: -40, max: -18, patron: 'Sonda ultracongelación' };
  if (t.includes('abatidor')) return { min: -40, max: 5, patron: 'Sonda núcleo / pincho 0 °C' };
  if (t.includes('obrador')) return { min: 5, max: 25, patron: 'Termohigrómetro ambiente' };
  if (t.includes('ferment')) return { min: 22, max: 32, patron: 'Sonda cámara fermentación' };
  if (t.includes('horno') || t.includes('calor')) return { min: 65, max: 260, patron: 'Termopar horno' };
  if (t.includes('vitrina') || t.includes('expositor')) return { min: 0, max: 8, patron: 'Sonda vitrina' };
  return { min: 0, max: 8, patron: 'Sonda cámara / agua-hielo 0 °C' };
}

export function evaluateTemp(
  punto: string,
  valor: number,
  limits: LimitsConfig,
  equipo?: EquipoFrio | null,
): { ok: boolean; message: string; min?: number; max?: number } {
  if (Number.isNaN(valor)) return { ok: false, message: 'Valor no numérico' };
  if (
    equipo &&
    typeof equipo.tempMin === 'number' &&
    typeof equipo.tempMax === 'number' &&
    Number.isFinite(equipo.tempMin) &&
    Number.isFinite(equipo.tempMax)
  ) {
    const ok = valor >= equipo.tempMin && valor <= equipo.tempMax;
    return {
      ok,
      min: equipo.tempMin,
      max: equipo.tempMax,
      message: ok
        ? `Dentro de límites (${equipo.tempMin}… ${equipo.tempMax} °C)`
        : `Fuera de límites ${equipo.name} (${equipo.tempMin}… ${equipo.tempMax} °C)`,
    };
  }
  const p = `${String(punto || '')} ${String(equipo?.tipo || '')}`.trim();
  for (const rule of limits.temp) {
    if (!rule.active) continue;
    try {
      const re = new RegExp(rule.match, 'i');
      if (re.test(p)) {
        const ok = valor >= rule.min && valor <= rule.max;
        return {
          ok,
          min: rule.min,
          max: rule.max,
          message: ok
            ? `Dentro de límites (${rule.min}… ${rule.max} °C)`
            : `Fuera de límites ${rule.label} (${rule.min}… ${rule.max} °C)`,
        };
      }
    } catch {
      // ignore invalid regex
    }
  }
  return { ok: true, message: 'Sin límite crítico específico para este punto' };
}

export function evaluatePesada(teo: number, real: number, pctLimit = 2.5): { ok: boolean; pct: number | null; message: string } {
  if (!teo || teo <= 0 || Number.isNaN(real)) return { ok: true, pct: null, message: '—' };
  const pct = ((real - teo) / teo) * 100;
  const ok = Math.abs(pct) <= pctLimit;
  return {
    ok,
    pct: Number(pct.toFixed(2)),
    message: ok ? 'Desvío aceptable' : `Desvío > ±${pctLimit} %`,
  };
}

export function isAgua(nombre: string): boolean {
  const n = String(nombre || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return n === 'agua' || n.startsWith('agua ') || /(^| )agua($| )/.test(n);
}

export interface LotEntry {
  id: string;
  producto: string;
  lote: string | null;
  caducidad: string | null;
  fecha: string | null;
  cantidad: number | null;
  esAgua: boolean;
  source: string;
}

export function collectLotEntries(records: AppccRecord[]): LotEntry[] {
  const sourceTypes: RecordType[] = ['recepcion', 'recepcion_tienda', 'inv_tienda', 'stock_seg', 'stock_min'];
  const entries: LotEntry[] = [];
  for (const r of records) {
    if (!sourceTypes.includes(r.type)) continue;
    if (r.ok === 'No conforme') continue;
    const prod = String(r.producto || r.materia || r.nombre || '').trim();
    if (!prod) continue;
    const lote = String(r.lote || r.loteProveedor || '').trim();
    if (isAgua(prod)) {
      entries.push({
        id: r.id,
        producto: prod,
        lote: null,
        caducidad: null,
        fecha: r.fecha || null,
        cantidad: r.cantidad != null ? Number(r.cantidad) : r.kg != null ? Number(r.kg) : null,
        esAgua: true,
        source: r.type,
      });
      continue;
    }
    if (!lote) continue;
    entries.push({
      id: r.id,
      producto: prod,
      lote,
      caducidad: String(r.caducidad || r.fechaCaducidad || '').trim().slice(0, 10) || null,
      fecha: r.fecha || null,
      cantidad: r.cantidad != null ? Number(r.cantidad) : r.kg != null ? Number(r.kg) : null,
      esAgua: false,
      source: r.type,
    });
  }
  return entries;
}

function matchProduct(a: string, b: string): boolean {
  const ka = normProductKey(a);
  const kb = normProductKey(b);
  if (!ka || !kb) return false;
  return ka === kb || ka.includes(kb) || kb.includes(ka);
}

export function lotsForIngredient(entries: LotEntry[], ingredientName: string): LotEntry[] {
  if (isAgua(ingredientName)) {
    return [
      {
        id: 'agua',
        producto: ingredientName,
        lote: null,
        caducidad: null,
        fecha: null,
        cantidad: null,
        esAgua: true,
        source: 'red',
      },
    ];
  }
  const today = todayStr();
  const filtered = entries.filter((e) => !e.esAgua && e.lote && matchProduct(e.producto, ingredientName));
  const byLote = new Map<string, LotEntry>();
  for (const e of filtered) {
    const k = e.lote!;
    const prev = byLote.get(k);
    if (!prev) {
      byLote.set(k, e);
    } else if ((e.caducidad && (!prev.caducidad || e.caducidad < prev.caducidad)) || (!e.caducidad && e.fecha && prev.fecha && e.fecha < prev.fecha)) {
      byLote.set(k, e);
    }
  }
  const list = Array.from(byLote.values());
  // Prefer non-expired lots first by earliest expiry (FEFO)
  list.sort((a, b) => {
    const aExp = a.caducidad && a.caducidad < today ? 1 : 0;
    const bExp = b.caducidad && b.caducidad < today ? 1 : 0;
    if (aExp !== bExp) return aExp - bExp;
    const ca = a.caducidad || '9999-99-99';
    const cb = b.caducidad || '9999-99-99';
    if (ca !== cb) return ca < cb ? -1 : 1;
    const fa = a.fecha || '9999-99-99';
    const fb = b.fecha || '9999-99-99';
    return fa < fb ? -1 : fa > fb ? 1 : 0;
  });
  return list;
}

export function planFromRecipe(receta: Receta, kgMasa: number, entries: LotEntry[]): FifoPlan {
  const ings = receta.ingredientes || [];
  const baseSum = ings.reduce((acc, i) => acc + (Number(i.cantidadTeorica) || 0), 0);
  const scale = baseSum > 0 && kgMasa > 0 ? kgMasa / baseSum : 1;

  const lineas: FifoPlanLine[] = ings.map((i) => {
    const nombre = i.nombre.trim();
    const teo = Number(i.cantidadTeorica) || 0;
    const need = Math.round(teo * scale * 1000) / 1000;
    const agua = isAgua(nombre);
    const lots = lotsForIngredient(entries, nombre);
    const pick = lots[0];
    return {
      nombre,
      kgRecetaBase: teo,
      kgNecesario: need,
      kgReal: need,
      lote: agua ? null : pick?.lote ?? 'SIN-LOTE',
      caducidad: agua ? null : pick?.caducidad ?? null,
      esAgua: agua,
      missingLot: !agua && !pick?.lote,
    };
  });

  const lotesResumen = lineas
    .map((l) => (l.esAgua ? `${l.nombre}: (agua red)` : `${l.nombre}: ${l.lote || 'SIN-LOTE'}`))
    .join(' | ');

  return {
    scale,
    baseSum,
    kgReal: kgMasa,
    lineas,
    lotesResumen,
  };
}

export function validateFifoPlan(plan: FifoPlan): FifoValidation {
  const today = todayStr();
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!plan.lineas.length) {
    errors.push('No hay ingredientes definidos para el plan FIFO.');
    return { ok: false, errors, warnings };
  }
  for (const l of plan.lineas) {
    if (l.esAgua) continue;
    if (l.missingLot || !l.lote || l.lote === 'SIN-LOTE') {
      errors.push(`Falta lote recibido en almacén para «${l.nombre}».`);
      continue;
    }
    if (l.caducidad) {
      if (l.caducidad < today) {
        errors.push(`FEFO: El lote ${l.lote} de «${l.nombre}» está caducado (${l.caducidad}).`);
      } else {
        const diff = daysBetween(today, l.caducidad);
        if (diff != null && diff >= 0 && diff <= 3) {
          warnings.push(`«${l.nombre}» lote ${l.lote} caduca en ${diff} día(s) (${l.caducidad}).`);
        }
      }
    }
  }
  return { ok: errors.length === 0, errors, warnings };
}

export function daysBetween(a: string, b: string): number | null {
  const d0 = new Date(`${a}T00:00:00`);
  const d1 = new Date(`${b}T00:00:00`);
  if (Number.isNaN(d0.getTime()) || Number.isNaN(d1.getTime())) return null;
  return Math.round((d1.getTime() - d0.getTime()) / 86400000);
}

export function inventoryByExpiry(records: AppccRecord[], warnDays = 7): {
  rows: ExpiryRow[];
  summary: { total: number; caducados: number; proximos: number; sinFecha: number; ok: number };
} {
  const today = todayStr();
  const entries = collectLotEntries(records);
  const rows: ExpiryRow[] = [];
  for (const e of entries) {
    if (e.esAgua || !e.lote) continue;
    const cad = e.caducidad ? e.caducidad.slice(0, 10) : null;
    let status: ExpiryRow['status'] = 'sin_fecha';
    let days: number | null = null;
    let statusLabel = 'Sin fecha';
    if (cad) {
      days = daysBetween(today, cad);
      if (days != null && days < 0) {
        status = 'caducado';
        statusLabel = `Caducado (${Math.abs(days)} d)`;
      } else if (days != null && days <= warnDays) {
        status = 'proximo';
        statusLabel = days === 0 ? 'Caduca hoy' : `Caduca en ${days} d`;
      } else {
        status = 'ok';
        statusLabel = 'Vigente';
      }
    }
    rows.push({
      id: e.id,
      producto: e.producto,
      lote: e.lote,
      caducidad: cad,
      fechaEntrada: e.fecha,
      cantidad: e.cantidad,
      source: e.source,
      status,
      daysLeft: days,
      statusLabel,
    });
  }
  const order: Record<ExpiryRow['status'], number> = { caducado: 0, proximo: 1, sin_fecha: 2, ok: 3 };
  rows.sort((a, b) => {
    if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
    return (a.caducidad || '9999-99-99').localeCompare(b.caducidad || '9999-99-99');
  });
  return {
    rows,
    summary: {
      total: rows.length,
      caducados: rows.filter((r) => r.status === 'caducado').length,
      proximos: rows.filter((r) => r.status === 'proximo').length,
      sinFecha: rows.filter((r) => r.status === 'sin_fecha').length,
      ok: rows.filter((r) => r.status === 'ok').length,
    },
  };
}

export function computeStockSummary(records: AppccRecord[]): StockSummaryRow[] {
  const movs = records.filter((r) => r.type === 'stock_mov');
  const map = new Map<string, StockSummaryRow>();
  for (const m of movs) {
    const name = String(m.producto || '').trim();
    if (!name || isCommercialName(name)) continue;
    const key = name.toLowerCase().replace(/\s+/g, ' ');
    const cur = map.get(key) ?? {
      producto: name,
      balance: 0,
      ud: String(m.ud || 'ud'),
      movs: 0,
      clase: (m.clase as 'mp' | 'pt' | '') || '',
    };
    const q = Number(m.cantidad) || 0;
    if (m.sentido === 'in' || m.sentido === 'entrada') cur.balance += q;
    else cur.balance -= q;
    cur.movs += 1;
    if (m.ud) cur.ud = String(m.ud);
    if (m.motivo === 'recepcion_mp' || m.motivo === 'consumo_fabricacion') cur.clase = 'mp';
    else if (m.motivo === 'fabricacion' || m.motivo === 'salida') cur.clase = cur.clase || 'pt';
    map.set(key, cur);
  }
  return Array.from(map.values()).sort((a, b) => a.producto.localeCompare(b.producto, 'es'));
}

export function stockBalanceForProduct(records: AppccRecord[], producto: string): number {
  const key = String(producto || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!key) return 0;
  let bal = 0;
  for (const m of records) {
    if (m.type !== 'stock_mov') continue;
    const mk = String(m.producto || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (mk !== key) continue;
    const q = Number(m.cantidad) || 0;
    if (m.sentido === 'in' || m.sentido === 'entrada') bal += q;
    else bal -= q;
  }
  return Math.round(bal * 1000) / 1000;
}

export function kgFromOutput(receta: Receta | undefined, cantidadReal: number, ud: string): number {
  if (ud.toLowerCase() === 'kg') return cantidadReal;
  const g = receta?.pesoUnitarioG;
  if (g && g > 0) return (cantidadReal * g) / 1000;
  return cantidadReal;
}

export function previewOtBomConsumption(
  recetas: Receta[],
  records: AppccRecord[],
  producto: string,
  cantidadReal: number,
  ud: string,
) {
  const key = normProductKey(producto);
  const receta = recetas.find((r) => r.activo && normProductKey(r.producto) === key);
  if (!receta) return { receta: null, kgMasa: 0, lines: [] };
  const kgMasa = kgFromOutput(receta, cantidadReal, ud);
  const scaled = scaleRecipe(receta, kgMasa).filter((l) => !isAgua(l.nombre) && l.cantidadEscalada > 0);
  const lines = scaled.map((l) => {
    const stockActual = stockBalanceForProduct(records, l.nombre);
    return {
      nombre: l.nombre,
      cantidad: l.cantidadEscalada,
      ud: 'kg',
      stockActual,
      insuficiente: stockActual + 1e-6 < l.cantidadEscalada,
    };
  });
  return { receta, kgMasa, lines };
}

export function buildStockMovementsForRecord(
  rec: AppccRecord,
  recetas: Receta[],
  existingRecords: AppccRecord[],
): AppccRecord[] {
  const created: AppccRecord[] = [];
  const alreadyHasRef = (refType: string, refId: string) =>
    existingRecords.some((m) => m.type === 'stock_mov' && m.refType === refType && m.refId === refId);

  if (rec.type === 'recepcion' && rec.ok !== 'No conforme') {
    const q = Number(rec.cantidad ?? rec.kg ?? 0);
    const prod = String(rec.producto || rec.materia || '').trim();
    if (q > 0 && prod && !alreadyHasRef('recepcion', rec.id)) {
      created.push({
        id: `sm_${uid()}`,
        type: 'stock_mov',
        ts: Date.now(),
        fecha: rec.fecha,
        instalacionId: rec.instalacionId,
        instalacionName: rec.instalacionName,
        registradoPor: rec.registradoPor,
        producto: prod,
        cantidad: q,
        ud: String(rec.ud || 'kg'),
        sentido: 'in',
        motivo: 'recepcion_mp',
        refType: 'recepcion',
        refId: rec.id,
        lote: String(rec.lote || ''),
        clase: 'mp',
      });
    }
  } else if (rec.type === 'ot_cierre') {
    const q = Number(rec.cantidadReal ?? rec.cantidad ?? 0);
    const prod = String(rec.producto || '').trim();
    if (q > 0 && prod && !alreadyHasRef('ot_cierre', rec.id)) {
      created.push({
        id: `sm_${uid()}`,
        type: 'stock_mov',
        ts: Date.now(),
        fecha: rec.fecha,
        instalacionId: rec.instalacionId,
        instalacionName: rec.instalacionName,
        registradoPor: rec.registradoPor,
        producto: prod,
        cantidad: q,
        ud: String(rec.ud || 'ud'),
        sentido: 'in',
        motivo: 'fabricacion',
        refType: 'ot_cierre',
        refId: rec.id,
        otId: rec.otId,
        lote: String(rec.lote || ''),
        clase: 'pt',
      });
      const recMatch = recetas.find((r) => r.activo && normProductKey(r.producto) === normProductKey(prod));
      if (recMatch) {
        const kgMasa = kgFromOutput(recMatch, q, String(rec.ud || 'ud'));
        const scaled = scaleRecipe(recMatch, kgMasa).filter((l) => !isAgua(l.nombre) && l.cantidadEscalada > 0);
        for (const l of scaled) {
          created.push({
            id: `sm_${uid()}`,
            type: 'stock_mov',
            ts: Date.now(),
            fecha: rec.fecha,
            instalacionId: rec.instalacionId,
            instalacionName: rec.instalacionName,
            registradoPor: rec.registradoPor,
            producto: l.nombre,
            cantidad: l.cantidadEscalada,
            ud: 'kg',
            sentido: 'out',
            motivo: 'consumo_fabricacion',
            refType: 'ot_cierre',
            refId: rec.id,
            otId: rec.otId,
            clase: 'mp',
          });
        }
      }
    }
  } else if (rec.type === 'salidas') {
    const q = Number(rec.cantidad ?? 0);
    const prod = String(rec.producto || '').trim();
    if (q > 0 && prod && !alreadyHasRef('salidas', rec.id)) {
      created.push({
        id: `sm_${uid()}`,
        type: 'stock_mov',
        ts: Date.now(),
        fecha: rec.fecha,
        instalacionId: rec.instalacionId,
        instalacionName: rec.instalacionName,
        registradoPor: rec.registradoPor,
        producto: prod,
        cantidad: q,
        ud: String(rec.ud || 'ud'),
        sentido: 'out',
        motivo: 'salida',
        refType: 'salidas',
        refId: rec.id,
        lote: String(rec.lote || ''),
        clase: 'pt',
      });
    }
  } else if (rec.type === 'mermas') {
    const q = Number(rec.cantidad ?? rec.kg ?? 0);
    const prod = String(rec.producto || '').trim();
    if (q > 0 && prod && !alreadyHasRef('mermas', rec.id)) {
      created.push({
        id: `sm_${uid()}`,
        type: 'stock_mov',
        ts: Date.now(),
        fecha: rec.fecha,
        instalacionId: rec.instalacionId,
        instalacionName: rec.instalacionName,
        registradoPor: rec.registradoPor,
        producto: prod,
        cantidad: q,
        ud: String(rec.ud || 'ud'),
        sentido: 'out',
        motivo: 'merma',
        refType: 'mermas',
        refId: rec.id,
        lote: String(rec.lote || ''),
        clase: 'pt',
      });
    }
  }

  return created;
}

export function buildAutoNcForRecord(
  rec: AppccRecord,
  limits: LimitsConfig,
  alertConfig: AlertConfig,
  existingRecords: AppccRecord[],
  equipos: EquipoFrio[] = [],
): AppccRecord | null {
  if (!alertConfig.enabled) return null;

  let candidate: {
    titulo: string;
    desc: string;
    origen: string;
    gravedad: 'Menor' | 'Mayor' | 'Crítica';
    pccPrp: string;
    severidadScore: number;
  } | null = null;

  if ((rec.type === 'temperaturas' || rec.type === 'temp_tienda') && alertConfig.tempOutOfRange) {
    const val = Number(rec.valor);
    const puntoStr = String(rec.punto || '');
    const eqMatch = equipos.find(
      (e) =>
        e.name.toLowerCase() === puntoStr.toLowerCase() &&
        (!rec.instalacionId || e.instalacionId === rec.instalacionId),
    );
    const ev = evaluateTemp(puntoStr, val, limits, eqMatch);
    if (rec.conforme === 'No' || !ev.ok) {
      candidate = {
        titulo: `PCC frío: temperatura fuera de rango — ${String(rec.punto || 'punto')}`,
        desc: `Valor ${val} °C en ${String(rec.punto || '—')} (${rec.instalacionName || 'Sede'}). ${String(rec.obs || '')}`,
        origen: 'Temperatura',
        gravedad: 'Crítica',
        pccPrp: 'PCC_TEMP',
        severidadScore: 6,
      };
    }
  } else if ((rec.type === 'limpieza' || rec.type === 'limpieza_tienda') && alertConfig.limpiezaNoOk) {
    if (rec.resultado === 'No conforme' || rec.resultado === 'Pendiente crítico') {
      candidate = {
        titulo: `PRP higiene: limpieza no conforme — ${String(rec.zona || 'zona')}`,
        desc: `Resultado: ${String(rec.resultado)} en ${String(rec.zona || '—')}. ${String(rec.obs || '')}`,
        origen: 'Limpieza',
        gravedad: 'Mayor',
        pccPrp: 'PRP_LIMPIEZA',
        severidadScore: 3,
      };
    }
  } else if (rec.type === 'recepcion' && alertConfig.recepcionNoConforme) {
    if (rec.ok === 'No conforme') {
      candidate = {
        titulo: `PRP recepción no conforme — ${String(rec.materia || rec.producto || 'MP')}`,
        desc: `Lote ${String(rec.lote || '—')} · ${String(rec.obs || 'Incidencia en controles de entrada')}`,
        origen: 'Recepción',
        gravedad: 'Mayor',
        pccPrp: 'PRP_RECEPCION',
        severidadScore: 3,
      };
    }
  } else if (rec.type === 'pesadas' && alertConfig.pesadaDesvio) {
    const pct = Number(rec.desvioPct);
    const lim = Number(alertConfig.pesadaDesvioPct || limits.pesadaPct || 2.5);
    if (!Number.isNaN(pct) && Math.abs(pct) > lim) {
      candidate = {
        titulo: `PCC pesada: desvío ${pct > 0 ? '+' : ''}${pct}% — ${String(rec.producto || '')}`,
        desc: `Real ${String(rec.kg)} kg vs teórico ${String(rec.kg_teo)} kg (límite ±${lim}%).`,
        origen: 'Pesadas',
        gravedad: 'Mayor',
        pccPrp: 'PCC_PESADA',
        severidadScore: 3,
      };
    }
  } else if (rec.type === 'gluten' && alertConfig.glutenNoOk) {
    if (rec.resultado === 'No conforme') {
      candidate = {
        titulo: `PCC sin gluten: no conforme — ${String(rec.zona || 'obrador')}`,
        desc: String(rec.obs || 'Posible contaminación cruzada detectada'),
        origen: 'Sin gluten',
        gravedad: 'Crítica',
        pccPrp: 'PCC_GLUTEN',
        severidadScore: 6,
      };
    }
  } else if (rec.type === 'proveedores' && alertConfig.proveedorCert) {
    const cad = String(rec.caducidad || '').slice(0, 10);
    if (rec.estado === 'Suspendido' || (cad && cad < todayStr())) {
      candidate = {
        titulo: `Proveedor MP en alerta — ${String(rec.proveedor || rec.nombre || '')}`,
        desc: `Estado: ${String(rec.estado || '—')} · Certificación: ${cad || 'sin fecha'}.`,
        origen: 'Proveedores',
        gravedad: 'Mayor',
        pccPrp: 'PRP_PROVEEDOR',
        severidadScore: 3,
      };
    }
  }

  if (!candidate) return null;

  const duplicate = existingRecords.some(
    (r) => r.type === 'nc' && r.titulo === candidate!.titulo && r.estado !== 'Cerrada' && r.fecha === rec.fecha,
  );
  if (duplicate) return null;

  return {
    id: `nc_${uid()}`,
    type: 'nc',
    ts: Date.now(),
    fecha: rec.fecha || todayStr(),
    instalacionId: rec.instalacionId,
    instalacionName: rec.instalacionName,
    registradoPor: 'Sistema APPCC',
    titulo: candidate.titulo,
    desc: candidate.desc,
    origen: candidate.origen,
    gravedad: candidate.gravedad,
    pccPrp: candidate.pccPrp,
    severidadScore: candidate.severidadScore,
    estado: 'Abierta',
    asignadoA: alertConfig.assignTo || 'Elena Torres',
    autoGenerated: true,
    accion: '',
    causaRaiz: '',
  };
}

export function searchLotTrace(records: AppccRecord[], query: string): LotSearchResult {
  const q = String(query || '').trim().toLowerCase();
  if (!q) {
    return { query: '', haciaAtras: [], fabricaciones: [], haciaAdelante: [], resumen: 'Introduce un código de lote.' };
  }
  const matchLot = (val?: unknown) => {
    const s = String(val || '').trim().toLowerCase();
    return Boolean(s && (s === q || s.includes(q) || q.includes(s)));
  };

  const haciaAtras = records.filter(
    (r) => ['recepcion', 'recepcion_tienda', 'inv_tienda'].includes(r.type) && matchLot(r.lote || r.loteProveedor),
  );
  const fabricaciones = records.filter((r) => {
    if (!['trazabilidad', 'pesadas', 'ot_cierre'].includes(r.type)) return false;
    if (matchLot(r.lote || r.loteProducto)) return true;
    if (r.lotes_mp && String(r.lotes_mp).toLowerCase().includes(q)) return true;
    if (Array.isArray(r.ingredientes)) {
      return (r.ingredientes as FifoPlanLine[]).some((ln) => matchLot(ln.lote));
    }
    return false;
  });
  const haciaAdelante = records.filter(
    (r) =>
      ['salidas', 'pedidos', 'mermas'].includes(r.type) &&
      (matchLot(r.lote || r.loteProducto) || (r.lineas && String(r.lineas).toLowerCase().includes(q))),
  );

  return {
    query,
    haciaAtras,
    fabricaciones,
    haciaAdelante,
    resumen: `Recepciones: ${haciaAtras.length} · Fabricaciones: ${fabricaciones.length} · Salidas/Mermas: ${haciaAdelante.length}`,
  };
}

export function assessNcSeverity(answers: {
  seguridadAlimentaria: 'no' | 'parcial' | 'si';
  extension: 'no' | 'parcial' | 'si';
  repeticion: 'no' | 'si';
  cliente: 'no' | 'parcial' | 'si';
}) {
  let score = 0;
  if (answers.seguridadAlimentaria === 'si') score += 3;
  else if (answers.seguridadAlimentaria === 'parcial') score += 1;
  if (answers.extension === 'si') score += 2;
  else if (answers.extension === 'parcial') score += 1;
  if (answers.repeticion === 'si') score += 1;
  if (answers.cliente === 'si') score += 3;
  else if (answers.cliente === 'parcial') score += 1;

  const gravedad: 'Menor' | 'Mayor' | 'Crítica' = score >= 5 ? 'Crítica' : score >= 2 ? 'Mayor' : 'Menor';
  const motivos: string[] = [];
  if (answers.seguridadAlimentaria === 'si') motivos.push('seguridad alimentaria');
  if (answers.extension === 'si') motivos.push('alcance amplio');
  if (answers.repeticion === 'si') motivos.push('reiterada');
  if (answers.cliente === 'si') motivos.push('cliente/autoridad');

  return {
    score,
    gravedad,
    motivo: motivos.length ? motivos.join(', ') : 'impacto limitado',
    mensaje:
      gravedad === 'Crítica'
        ? 'Crítica: acción inmediata y bloqueo de lote si aplica'
        : gravedad === 'Mayor'
          ? 'Mayor: abrir NC y planificar acción correctora'
          : 'Menor: registrar y vigilar tendencia',
  };
}

export async function verifyWorkerPin(
  workers: Worker[],
  nombre: string,
  pin: string,
  requiredDept?: RoleId,
): Promise<Worker> {
  const cleanName = String(nombre || '').trim().toLowerCase();
  const cleanPin = String(pin || '').trim();
  if (!cleanName) throw new Error('Selecciona el operario que firma.');
  if (!/^\d{4,6}$/.test(cleanPin)) throw new Error('Introduce un PIN personal de 4 a 6 dígitos.');

  const candidate = workers.find(
    (w) =>
      w.activo &&
      w.nombre.trim().toLowerCase() === cleanName &&
      (!requiredDept || w.deptos.includes(requiredDept)),
  );
  if (!candidate || !(await verifyPinHash(cleanPin, candidate.pinHash))) {
    throw new Error(`El PIN no corresponde a «${nombre}» o no está activo.`);
  }
  return candidate;
}

export interface CleaningDueTask {
  zona: string;
  frecuencia: CleaningFrequency;
  lastDate: string | null;
  daysSince: number | null;
  dueStatus: 'vencida' | 'pendiente_hoy' | 'al_dia';
}

export function computePendingCleaningTasks(
  zonas: string[],
  schedules: Record<string, CleaningFrequency> | undefined,
  records: AppccRecord[],
  instalacionId: string,
  recordType: 'limpieza' | 'limpieza_tienda' = 'limpieza',
): CleaningDueTask[] {
  const today = todayStr();
  const list: CleaningDueTask[] = [];

  for (const zona of zonas) {
    const frecuencia: CleaningFrequency = schedules?.[zona] || 'diaria';
    const matching = records.filter(
      (r) =>
        r.type === recordType &&
        (!r.instalacionId || r.instalacionId === instalacionId) &&
        String(r.zona || '').toLowerCase() === zona.toLowerCase(),
    );
    const lastRec = matching[0];
    const lastDate = lastRec?.fecha ? String(lastRec.fecha).slice(0, 10) : null;
    const daysSince = lastDate ? daysBetween(lastDate, today) : null;

    let dueStatus: CleaningDueTask['dueStatus'] = 'al_dia';
    if (frecuencia === 'turno' || frecuencia === 'diaria') {
      if (!lastDate) dueStatus = 'vencida';
      else if (lastDate < today) dueStatus = daysSince != null && daysSince >= 2 ? 'vencida' : 'pendiente_hoy';
    } else if (frecuencia === 'semanal') {
      if (!lastDate) dueStatus = 'vencida';
      else if (daysSince != null && daysSince >= 8) dueStatus = 'vencida';
      else if (daysSince != null && daysSince >= 7) dueStatus = 'pendiente_hoy';
    } else if (frecuencia === 'mensual') {
      if (!lastDate) dueStatus = 'vencida';
      else if (daysSince != null && daysSince >= 32) dueStatus = 'vencida';
      else if (daysSince != null && daysSince >= 28) dueStatus = 'pendiente_hoy';
    }

    list.push({
      zona,
      frecuencia,
      lastDate,
      daysSince,
      dueStatus,
    });
  }

  const order: Record<CleaningDueTask['dueStatus'], number> = {
    vencida: 0,
    pendiente_hoy: 1,
    al_dia: 2,
  };
  return list.sort((a, b) => order[a.dueStatus] - order[b.dueStatus]);
}

export interface EquipmentCalibrationStatus {
  equipo: EquipoFrio;
  frecuencia: CalibrationFrequency;
  lastDate: string | null;
  daysSince: number | null;
  intervalDays: number;
  dueStatus: 'vencida' | 'proxima' | 'al_dia';
  lastResult: string | null;
}

export function calibrationIntervalDays(freq?: CalibrationFrequency): number {
  if (freq === 'semanal') return 7;
  if (freq === 'trimestral') return 90;
  if (freq === 'anual') return 365;
  return 30;
}

export function computeEquipmentCalibrations(
  equipos: EquipoFrio[],
  records: AppccRecord[],
  instalacionId?: string,
): EquipmentCalibrationStatus[] {
  const today = todayStr();
  const calRecs = records.filter((r) => r.type === 'equipos');

  const out: EquipmentCalibrationStatus[] = [];
  for (const eq of equipos) {
    if (!eq.active) continue;
    if (instalacionId && eq.instalacionId !== instalacionId) continue;
    const frecuencia: CalibrationFrequency = eq.frecuenciaCalibracion || 'mensual';
    const intervalDays = calibrationIntervalDays(frecuencia);

    const eqKey = eq.name.trim().toLowerCase();
    const match = calRecs.find((r) => {
      const target = String(r.equipo || r.punto || '').trim().toLowerCase();
      return target === eqKey || target.includes(eqKey) || eqKey.includes(target);
    });

    const lastDate = match?.fecha ? String(match.fecha).slice(0, 10) : null;
    const daysSince = lastDate ? daysBetween(lastDate, today) : null;
    let dueStatus: EquipmentCalibrationStatus['dueStatus'] = 'al_dia';
    if (!lastDate || (daysSince != null && daysSince >= intervalDays)) {
      dueStatus = 'vencida';
    } else if (daysSince != null && daysSince >= Math.max(1, intervalDays - 5)) {
      dueStatus = 'proxima';
    }

    out.push({
      equipo: eq,
      frecuencia,
      lastDate,
      daysSince,
      intervalDays,
      dueStatus,
      lastResult: match?.resultado ? String(match.resultado) : null,
    });
  }

  const order: Record<EquipmentCalibrationStatus['dueStatus'], number> = {
    vencida: 0,
    proxima: 1,
    al_dia: 2,
  };
  return out.sort((a, b) => order[a.dueStatus] - order[b.dueStatus]);
}

export interface GlutenReleaseStatus {
  status: 'ok' | 'failed' | 'missing';
  matchingCheck?: AppccRecord;
  reason: string;
}

export function checkLotGlutenRelease(
  records: AppccRecord[],
  producto: string,
  lote?: string,
): GlutenReleaseStatus {
  const cleanProd = normProductKey(producto);
  const cleanLote = String(lote || '').trim().toLowerCase();
  if (!cleanProd && !cleanLote) {
    return { status: 'missing', reason: 'Selecciona un producto y lote para comprobar su control sin gluten.' };
  }

  const glutenRecs = records.filter((r) => r.type === 'gluten');
  const exactLotMatch = cleanLote
    ? glutenRecs.find((r) => String(r.loteProducto || r.lote || '').trim().toLowerCase() === cleanLote)
    : undefined;

  if (exactLotMatch) {
    if (exactLotMatch.resultado === 'No conforme') {
      return {
        status: 'failed',
        matchingCheck: exactLotMatch,
        reason: `El lote ${lote} tiene un control sin gluten NO CONFORME (${exactLotMatch.fecha}). Bloqueado para expedición.`,
      };
    }
    return {
      status: 'ok',
      matchingCheck: exactLotMatch,
      reason: `Control sin gluten conforme para lote ${lote} (${exactLotMatch.fecha}).`,
    };
  }

  // Fallback: check product-level same-batch / recent failed or passing ELISA control
  const prodMatches = cleanProd
    ? glutenRecs.filter((r) => {
        const rp = normProductKey(String(r.producto || ''));
        return Boolean(rp && (rp === cleanProd || rp.includes(cleanProd) || cleanProd.includes(rp)));
      })
    : [];

  const failedProd = prodMatches.find((r) => r.resultado === 'No conforme');
  if (failedProd && (!cleanLote || !failedProd.loteProducto)) {
    return {
      status: 'failed',
      matchingCheck: failedProd,
      reason: `Último control sin gluten para «${producto}» resultó NO CONFORME (${failedProd.fecha}).`,
    };
  }

  const recentPass = prodMatches.find((r) => {
    if (r.resultado !== 'Conforme') return false;
    const diff = daysBetween(String(r.fecha || ''), todayStr());
    return diff != null && diff >= 0 && diff <= 2;
  });

  if (recentPass && !cleanLote) {
    return {
      status: 'ok',
      matchingCheck: recentPass,
      reason: `Control sin gluten reciente conforme (${recentPass.fecha}).`,
    };
  }

  return {
    status: 'missing',
    matchingCheck: recentPass,
    reason: cleanLote
      ? `Sin test ELISA sin gluten específico vinculado al lote ${lote}. Requiere verificación o visto bueno de Calidad.`
      : `Sin control sin gluten vinculado hoy a «${producto}».`,
  };
}

export interface TempTrendPoint {
  id: string;
  date: string;
  hora: string;
  valor: number;
  ok: boolean;
}

export function buildTempTrendSeries(
  records: AppccRecord[],
  equipoName: string,
  days = 7,
  recordType?: 'temperaturas' | 'temp_tienda',
): {
  points: TempTrendPoint[];
  min: number | null;
  max: number | null;
  avg: number | null;
  outCount: number;
} {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const cutoffStr = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;
  const eqLow = equipoName.trim().toLowerCase();

  const filtered = records
    .filter((r) => (recordType ? r.type === recordType : r.type === 'temperaturas' || r.type === 'temp_tienda'))
    .filter((r) => String(r.punto || '').trim().toLowerCase() === eqLow)
    .filter((r) => String(r.fecha || '') >= cutoffStr && typeof r.valor === 'number' && !Number.isNaN(r.valor))
    .slice()
    .sort((a, b) => (a.ts || 0) - (b.ts || 0));

  const points: TempTrendPoint[] = filtered.map((r) => ({
    id: r.id,
    date: r.fecha,
    hora: String(r.hora || ''),
    valor: Number(r.valor),
    ok: r.conforme !== 'No',
  }));

  if (points.length === 0) {
    return { points: [], min: null, max: null, avg: null, outCount: 0 };
  }

  const vals = points.map((p) => p.valor);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const avg = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
  const outCount = points.filter((p) => !p.ok).length;

  return { points, min, max, avg, outCount };
}

export function buildRecipesCsvTemplate(): string {
  const header = 'Producto;Siglas;PesoUnitarioG;Alergenos;Ingrediente;CantidadKg;Notas';
  const rows = [
    'Magdalena almendra sin gluten;MASG;65;Huevo,Frutos de cáscara;Huevo líquido pasteurizado;5;Horneado 190 °C 18 min',
    'Magdalena almendra sin gluten;MASG;65;Huevo,Frutos de cáscara;Harina de almendra;4.2;Horneado 190 °C 18 min',
    'Magdalena almendra sin gluten;MASG;65;Huevo,Frutos de cáscara;Azúcar blanco;3.8;Horneado 190 °C 18 min',
    'Magdalena almendra sin gluten;MASG;65;Huevo,Frutos de cáscara;Aceite de girasol;3;Horneado 190 °C 18 min',
  ];
  return '\uFEFF' + [header, ...rows].join('\n');
}

export function parseRecipesCsv(csvText: string): Receta[] {
  const rawLines = String(csvText || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (rawLines.length < 2) return [];

  const sep = rawLines[0].includes(';') ? ';' : ',';
  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === sep && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = parseLine(rawLines[0]).map((h) => h.toLowerCase());
  const idxProd = headers.findIndex((h) => h.includes('product'));
  const idxSig = headers.findIndex((h) => h.includes('sigl'));
  const idxPeso = headers.findIndex((h) => h.includes('peso'));
  const idxAlerg = headers.findIndex((h) => h.includes('alerg'));
  const idxIng = headers.findIndex((h) => h.includes('ingred'));
  const idxCant = headers.findIndex((h) => h.includes('cant') || h.includes('kg'));
  const idxNotas = headers.findIndex((h) => h.includes('nota'));

  if (idxProd < 0 || idxIng < 0 || idxCant < 0) {
    throw new Error('La cabecera CSV debe incluir al menos: Producto, Ingrediente y CantidadKg.');
  }

  const grouped = new Map<string, Receta>();

  for (const rowLine of rawLines.slice(1)) {
    const cols = parseLine(rowLine);
    const producto = (cols[idxProd] || '').trim();
    const ingName = (cols[idxIng] || '').trim();
    const kgVal = Number(String(cols[idxCant] || '0').replace(',', '.'));
    if (!producto || !ingName || !(kgVal > 0)) continue;

    const key = normProductKey(producto);
    let rec = grouped.get(key);
    if (!rec) {
      const rawSig = idxSig >= 0 ? cols[idxSig]?.trim() : '';
      const rawPeso = idxPeso >= 0 ? Number(String(cols[idxPeso] || '').replace(',', '.')) : NaN;
      const rawAlerg = idxAlerg >= 0 ? cols[idxAlerg] || '' : '';
      const alergenos = rawAlerg
        .split(/[,|/]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const notas = idxNotas >= 0 ? cols[idxNotas]?.trim() || '' : '';

      rec = {
        id: `rec_csv_${makeSiglas(producto).toLowerCase()}_${uid().slice(0, 5)}`,
        producto,
        siglas: (rawSig || makeSiglas(producto)).toUpperCase(),
        pesoUnitarioG: Number.isFinite(rawPeso) && rawPeso > 0 ? rawPeso : undefined,
        activo: true,
        notas,
        alergenos,
        origenErp: 'manual',
        ingredientes: [],
        updatedAt: new Date().toISOString(),
      };
      grouped.set(key, rec);
    }

    const existingIng = rec.ingredientes.find(
      (i) => i.nombre.trim().toLowerCase() === ingName.toLowerCase(),
    );
    if (existingIng) {
      existingIng.cantidadTeorica = Math.round((existingIng.cantidadTeorica + kgVal) * 1000) / 1000;
    } else {
      rec.ingredientes.push({ nombre: ingName, cantidadTeorica: kgVal });
    }
  }

  return Array.from(grouped.values()).filter((r) => r.ingredientes.length > 0);
}
