import crypto from 'crypto';
import dns from 'dns/promises';
import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = 3000;
const OBRADOR_ID = 'obrador_ventilla';
const BOOTSTRAP_ADMIN_EMAIL = 'calidad.laoriental@gmail.com';

// Load Firebase project & database ID for JWT + Firestore REST role verification (no Admin IAM required)
let FIREBASE_PROJECT_ID = '';
let FIREBASE_DATABASE_ID = '(default)';
try {
  const fbCfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(fbCfgPath)) {
    const parsedCfg = JSON.parse(fs.readFileSync(fbCfgPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    FIREBASE_PROJECT_ID = String(parsedCfg.projectId || '').trim();
    if (parsedCfg.firestoreDatabaseId && parsedCfg.firestoreDatabaseId.trim()) {
      FIREBASE_DATABASE_ID = parsedCfg.firestoreDatabaseId.trim();
    }
  }
} catch {
  FIREBASE_PROJECT_ID = '';
}

// Path-confined local storage for ERP API keys, live mirror & inbound ERP command inbox
const DATA_DIR = path.resolve(__dirname, process.env.CLOUD_DATA_DIR || '.data');
const MIRROR_FILE = path.resolve(DATA_DIR, 'erp-mirror.json');
const INBOX_FILE = path.resolve(DATA_DIR, 'erp-inbox.json');
const AUTH_FILE = path.resolve(DATA_DIR, 'erp-auth.json');
const ERP_SECRETS_FILE = path.resolve(DATA_DIR, 'erp-secrets.enc.json');
const ERP_KEY_FILE = path.resolve(DATA_DIR, '.erp-vault-key');

function assertConfinedPath(targetPath: string): void {
  if (!targetPath.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Ruta fuera del directorio autorizado');
  }
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJsonConfined<T>(filePath: string, fallback: T): T {
  assertConfinedPath(filePath);
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  assertConfinedPath(filePath);
  ensureDataDir();
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  assertConfinedPath(tmpPath);
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

const SENSITIVE_STRIP_KEYS = new Set([
  '_plainPinOnce',
  'demoPinHint',
  'pinHash',
  'pinVault',
  'pin',
  'odooPassword',
  'proxyToken',
  'supabaseAnonKey',
]);

function sanitizeJsonValue(val: unknown, depth = 0): unknown {
  if (depth > 8 || val === undefined) return undefined;
  if (val === null || typeof val === 'boolean' || typeof val === 'number') return val;
  if (typeof val === 'string') return val.length > 8000 ? val.slice(0, 8000) : val;
  if (Array.isArray(val)) {
    return val.slice(0, 5000).map((item) => sanitizeJsonValue(item, depth + 1));
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (SENSITIVE_STRIP_KEYS.has(k)) continue;
      const sv = sanitizeJsonValue(v, depth + 1);
      if (sv !== undefined) out[k] = sv;
    }
    return out;
  }
  return String(val);
}

// --- Simple In-Memory Rate Limiting for Privileged Endpoints ---
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(bucketKey: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(bucketKey);
  if (!entry || entry.resetAt <= now) {
    rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

// --- SSRF Validation ---
function isPrivateOrBlockedIp(ip: string): boolean {
  const norm = ip.toLowerCase().trim();
  if (!norm) return true;
  if (norm === '::1' || norm === '::' || norm.startsWith('fc') || norm.startsWith('fd') || norm.startsWith('fe80:')) {
    return true;
  }
  if (norm.startsWith('::ffff:')) {
    return isPrivateOrBlockedIp(norm.slice(7));
  }
  if (!net.isIPv4(norm)) return false;
  const parts = norm.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

async function validateExternalHttpUrl(raw: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error('URL externa no válida.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Solo se permiten esquemas http: o https:.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('No incluyas credenciales embebidas en la URL.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Host externo bloqueado por seguridad.');
  }
  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('IP privada o reservada bloqueada.');
    }
    return parsed;
  }
  try {
    const resolved = await dns.lookup(host, { all: true });
    if (!resolved.length || resolved.some((r) => isPrivateOrBlockedIp(r.address))) {
      throw new Error('El dominio resuelve a una dirección privada o restringida.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('restringida')) throw err;
    throw new Error(`No se pudo resolver el host externo (${host}).`);
  }
  return parsed;
}

// --- Firebase ID Token Verification & Obrador Membership Gate ---
let certCache: { certs: Record<string, string>; expiresAt: number } = { certs: {}, expiresAt: 0 };

async function getGoogleSecureTokenCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certCache.expiresAt > now && Object.keys(certCache.certs).length > 0) {
    return certCache.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(8000) },
  );
  if (!resp.ok) throw new Error('No se pudieron descargar certificados de autenticación');
  const certs = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get('cache-control') || '';
  const match = cc.match(/max-age=(\d+)/);
  const maxAgeMs = match ? Math.max(60, Number(match[1])) * 1000 : 300_000;
  certCache = { certs, expiresAt: now + maxAgeMs };
  return certs;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  rawToken: string;
  obradorRole?: string;
}

async function verifyFirebaseBearerToken(req: Request): Promise<VerifiedFirebaseUser | null> {
  if (!FIREBASE_PROJECT_ID) return null;
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    let certs = await getGoogleSecureTokenCerts(false);
    let pem = certs[header.kid];
    if (!pem) {
      certs = await getGoogleSecureTokenCerts(true);
      pem = certs[header.kid];
    }
    if (!pem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    const sigOk = verifier.verify(pem, Buffer.from(parts[2], 'base64url'));
    if (!sigOk) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string') return null;
    if (!payload.exp || payload.exp <= nowSec) return null;
    if (payload.iat && payload.iat > nowSec + 300) return null;
    if (payload.email_verified !== true) return null;

    return {
      uid: payload.sub,
      email: String(payload.email || ''),
      emailVerified: true,
      rawToken: token,
    };
  } catch {
    return null;
  }
}

const memberRoleCache = new Map<string, { role: string | null; active: boolean; expiresAt: number }>();

async function fetchObradorMemberRole(user: VerifiedFirebaseUser): Promise<{ role: string | null; active: boolean }> {
  if (user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
    return { role: 'admin', active: true };
  }
  const now = Date.now();
  const cached = memberRoleCache.get(user.uid);
  if (cached && cached.expiresAt > now) {
    return { role: cached.role, active: cached.active };
  }
  if (!FIREBASE_PROJECT_ID) return { role: null, active: false };
  try {
    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents/obradores/${OBRADOR_ID}/members/${encodeURIComponent(user.uid)}`;
    const resp = await fetch(docUrl, {
      headers: { Authorization: `Bearer ${user.rawToken}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) {
      memberRoleCache.set(user.uid, { role: null, active: false, expiresAt: now + 15_000 });
      return { role: null, active: false };
    }
    const docData = (await resp.json()) as {
      fields?: {
        role?: { stringValue?: string };
        active?: { booleanValue?: boolean };
      };
    };
    const role = docData.fields?.role?.stringValue || null;
    const active = docData.fields?.active?.booleanValue === true;
    memberRoleCache.set(user.uid, { role, active, expiresAt: now + 30_000 });
    return { role, active };
  } catch {
    return { role: null, active: false };
  }
}

async function requireObradorMember(req: Request, res: Response, next: NextFunction): Promise<void> {
  const user = await verifyFirebaseBearerToken(req);
  if (!user) {
    res.status(401).json({ error: 'Inicia sesión con tu cuenta Google autorizada.' });
    return;
  }
  const membership = await fetchObradorMemberRole(user);
  if (!membership.active || !membership.role) {
    res.status(403).json({ error: 'Tu cuenta Google no pertenece al obrador autorizado.' });
    return;
  }
  user.obradorRole = membership.role;
  (req as Request & { firebaseUser?: VerifiedFirebaseUser }).firebaseUser = user;
  next();
}

async function requireObradorAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  const user = await verifyFirebaseBearerToken(req);
  if (!user) {
    res.status(401).json({ error: 'Inicia sesión con tu cuenta Google autorizada.' });
    return;
  }
  const membership = await fetchObradorMemberRole(user);
  if (!membership.active || (membership.role !== 'admin' && membership.role !== 'calidad')) {
    res.status(403).json({ error: 'Acción reservada exclusivamente a Calidad o Dirección del obrador.' });
    return;
  }
  user.obradorRole = membership.role;
  (req as Request & { firebaseUser?: VerifiedFirebaseUser }).firebaseUser = user;
  next();
}

// Single-use short-lived SSE stream tickets (avoids exposing Firebase JWTs in URL query strings)
const streamTickets = new Map<string, { uid: string; expiresAt: number }>();

function pruneExpiredTickets(): void {
  const now = Date.now();
  for (const [k, v] of streamTickets.entries()) {
    if (v.expiresAt <= now) streamTickets.delete(k);
  }
}

// --- ERP API Key Storage & Timing-Safe Verification ---
interface ErpAuthFile {
  salt: string;
  hash: string;
  prefix: string;
  createdAt: string;
  createdBy: string;
}

function timingSafeStrEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashErpApiKey(rawKey: string, salt: string): string {
  return crypto.scryptSync(rawKey, salt, 32).toString('hex');
}

function verifyErpApiKey(req: Request): boolean {
  const bearer = String(req.headers.authorization || '').startsWith('Bearer ')
    ? String(req.headers.authorization || '').slice(7).trim()
    : '';
  const headerKey = String(req.headers['x-erp-api-key'] || '').trim();
  const candidate = bearer || headerKey;
  if (!candidate) return false;

  const envKey = String(process.env.ERP_API_KEY || '').trim();
  if (envKey) {
    return timingSafeStrEqual(candidate, envKey);
  }

  const stored = readJsonConfined<ErpAuthFile | null>(AUTH_FILE, null);
  if (!stored || !stored.salt || !stored.hash) return false;
  const calc = hashErpApiKey(candidate, stored.salt);
  return timingSafeStrEqual(calc, stored.hash);
}

function requireErpApiKey(req: Request, res: Response, next: NextFunction): void {
  if (!verifyErpApiKey(req)) {
    res.status(401).json({ error: 'API Key de ERP no válida o ausente (Authorization: Bearer <key>).' });
    return;
  }
  next();
}

// --- Encrypted Server Vault for ERP Credentials (AES-256-GCM) ---
interface StoredErpSecrets {
  odooPassword?: string;
  proxyToken?: string;
  supabaseAnonKey?: string;
  updatedAt?: string;
  updatedBy?: string;
}

function getErpVaultMasterKey(): Buffer {
  const envMaster = String(process.env.ERP_VAULT_MASTER_KEY || '').trim();
  if (envMaster) {
    return crypto.createHash('sha256').update(envMaster).digest();
  }
  assertConfinedPath(ERP_KEY_FILE);
  ensureDataDir();
  if (fs.existsSync(ERP_KEY_FILE)) {
    const rawHex = fs.readFileSync(ERP_KEY_FILE, 'utf8').trim();
    if (/^[a-f0-9]{64}$/i.test(rawHex)) {
      return Buffer.from(rawHex, 'hex');
    }
  }
  const fresh = crypto.randomBytes(32);
  fs.writeFileSync(ERP_KEY_FILE, fresh.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  return fresh;
}

function readEncryptedErpSecrets(): StoredErpSecrets {
  assertConfinedPath(ERP_SECRETS_FILE);
  if (!fs.existsSync(ERP_SECRETS_FILE)) return {};
  try {
    const wrapper = JSON.parse(fs.readFileSync(ERP_SECRETS_FILE, 'utf8')) as {
      iv?: string;
      tag?: string;
      data?: string;
    };
    if (!wrapper.iv || !wrapper.tag || !wrapper.data) return {};
    const key = getErpVaultMasterKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(wrapper.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(wrapper.tag, 'base64'));
    const dec = Buffer.concat([decipher.update(Buffer.from(wrapper.data, 'base64')), decipher.final()]);
    return JSON.parse(dec.toString('utf8')) as StoredErpSecrets;
  } catch {
    return {};
  }
}

function writeEncryptedErpSecrets(secrets: StoredErpSecrets): void {
  const key = getErpVaultMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(secrets), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  writeJsonAtomic(ERP_SECRETS_FILE, {
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: enc.toString('base64'),
    updatedAt: secrets.updatedAt || new Date().toISOString(),
  });
}

// --- Mirror & Inbox State ---
interface MirrorRecord {
  id: string;
  type: string;
  ts: number;
  fecha: string;
  instalacionId?: string;
  instalacionName?: string;
  registradoPor?: string;
  [key: string]: unknown;
}

interface MirrorState {
  updatedAt: string | null;
  revision: number;
  instalaciones: Array<Record<string, unknown>>;
  recetas: Array<Record<string, unknown>>;
  records: MirrorRecord[];
}

interface ErpInboxCommand {
  id: string;
  kind: 'orden_trabajo' | 'receta' | 'recepcion';
  createdAt: string;
  source: string;
  payload: Record<string, unknown>;
}

const DEFAULT_MIRROR: MirrorState = {
  updatedAt: null,
  revision: 0,
  instalaciones: [],
  recetas: [],
  records: [],
};

let mirrorState: MirrorState = readJsonConfined<MirrorState>(MIRROR_FILE, DEFAULT_MIRROR);
let inboxQueue: ErpInboxCommand[] = readJsonConfined<ErpInboxCommand[]>(INBOX_FILE, []);
const inboxSseClients = new Set<Response>();

function broadcastInboxCommand(cmd: ErpInboxCommand): void {
  const payload = `event: erp_command\ndata: ${JSON.stringify(cmd)}\n\n`;
  for (const client of inboxSseClients) {
    try {
      client.write(payload);
    } catch {
      inboxSseClients.delete(client);
    }
  }
}

function summarizeMirrorStock(records: MirrorRecord[]) {
  const movs = records.filter((r) => r.type === 'stock_mov');
  const map = new Map<
    string,
    { producto: string; balance: number; ud: string; movs: number; clase: string }
  >();
  for (const m of movs) {
    const name = String(m.producto || '').trim();
    if (!name) continue;
    const key = name.toLowerCase().replace(/\s+/g, ' ');
    const cur = map.get(key) ?? {
      producto: name,
      balance: 0,
      ud: String(m.ud || 'ud'),
      movs: 0,
      clase: String(m.clase || ''),
    };
    const q = Number(m.cantidad) || 0;
    if (m.sentido === 'in' || m.sentido === 'entrada') cur.balance += q;
    else cur.balance -= q;
    cur.movs += 1;
    if (m.ud) cur.ud = String(m.ud);
    map.set(key, cur);
  }
  return Array.from(map.values())
    .map((r) => ({ ...r, balance: Math.round(r.balance * 1000) / 1000 }))
    .sort((a, b) => a.producto.localeCompare(b.producto, 'es'));
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'appcc-obrador-ventilla',
      firebaseProjectConfigured: Boolean(FIREBASE_PROJECT_ID),
      hasOdooEnv: Boolean(process.env.ODOO_URL && process.env.ODOO_URL.trim()),
      hasErpApiKeyEnv: Boolean(process.env.ERP_API_KEY && process.env.ERP_API_KEY.trim()),
    });
  });

  // --- Cloud Mirror (Syncs sanitized Firebase client state for ERP REST API queries) ---
  app.post('/api/cloud/mirror', requireObradorMember, (req, res) => {
    const body = sanitizeJsonValue(req.body) as Partial<MirrorState> | undefined;
    if (!body || !Array.isArray(body.records)) {
      res.status(400).json({ error: 'Cuerpo de espejo no válido' });
      return;
    }
    const cleanRecords = (body.records as MirrorRecord[])
      .filter((r) => r && r.type !== 'audit_log')
      .slice(0, 1500);
    mirrorState = {
      updatedAt: new Date().toISOString(),
      revision: (mirrorState.revision || 0) + 1,
      instalaciones: Array.isArray(body.instalaciones) ? body.instalaciones.slice(0, 40) : mirrorState.instalaciones,
      recetas: Array.isArray(body.recetas) ? body.recetas.slice(0, 200) : mirrorState.recetas,
      records: cleanRecords,
    };
    writeJsonAtomic(MIRROR_FILE, mirrorState);
    res.json({ ok: true, revision: mirrorState.revision, updatedAt: mirrorState.updatedAt });
  });

  // --- ERP API Status & Key Management (Authenticated Obrador Members / Admins) ---
  app.get('/api/erp/v1/status', requireObradorMember, (_req, res) => {
    const envKey = Boolean(process.env.ERP_API_KEY && process.env.ERP_API_KEY.trim());
    const stored = readJsonConfined<ErpAuthFile | null>(AUTH_FILE, null);
    res.json({
      ok: true,
      keyConfigured: envKey || Boolean(stored?.hash),
      keySource: envKey ? 'env' : stored?.hash ? 'claimed' : 'none',
      keyPrefix: envKey ? 'env***' : stored?.prefix || null,
      mirrorUpdatedAt: mirrorState.updatedAt,
      mirrorRecordsCount: mirrorState.records.length,
      pendingInboxCount: inboxQueue.length,
      endpoints: [
        'GET /api/erp/v1/stock',
        'GET /api/erp/v1/produccion',
        'GET /api/erp/v1/lotes/:lote',
        'GET /api/erp/v1/calidad',
        'POST /api/erp/v1/ordenes',
        'POST /api/erp/v1/recetas',
        'POST /api/erp/v1/recepciones',
      ],
    });
  });

  app.post('/api/erp/v1/auth/claim-key', requireObradorAdmin, (req, res) => {
    const user = (req as Request & { firebaseUser: VerifiedFirebaseUser }).firebaseUser;
    if (!checkRateLimit(`claim:${user.uid}`, 6, 60_000)) {
      res.status(429).json({ error: 'Demasiadas solicitudes de clave API. Espera un minuto.' });
      return;
    }
    if (process.env.ERP_API_KEY && process.env.ERP_API_KEY.trim()) {
      res.status(409).json({
        error: 'La clave ERP está gestionada por la variable de entorno ERP_API_KEY en el servidor.',
      });
      return;
    }
    const rawKey = `appcc_live_${crypto.randomBytes(20).toString('hex')}`;
    const salt = crypto.randomBytes(16).toString('hex');
    const authData: ErpAuthFile = {
      salt,
      hash: hashErpApiKey(rawKey, salt),
      prefix: rawKey.slice(0, 16) + '…',
      createdAt: new Date().toISOString(),
      createdBy: user.email || user.uid,
    };
    writeJsonAtomic(AUTH_FILE, authData);
    res.json({
      ok: true,
      apiKey: rawKey,
      prefix: authData.prefix,
      createdAt: authData.createdAt,
    });
  });

  // --- Browser Inbox Stream & Ack (Ingests ERP POST orders/recipes/receptions into Firestore) ---
  app.get('/api/erp/v1/inbox', requireObradorMember, (_req, res) => {
    res.json({ ok: true, items: inboxQueue });
  });

  app.post('/api/erp/v1/inbox/ack', requireObradorMember, (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    if (!ids.length) {
      res.status(400).json({ error: 'Se requiere lista de ids.' });
      return;
    }
    const idSet = new Set(ids);
    inboxQueue = inboxQueue.filter((item) => !idSet.has(item.id));
    writeJsonAtomic(INBOX_FILE, inboxQueue);
    res.json({ ok: true, remaining: inboxQueue.length });
  });

  app.post('/api/erp/v1/inbox/stream-ticket', requireObradorMember, (req, res) => {
    pruneExpiredTickets();
    const user = (req as Request & { firebaseUser: VerifiedFirebaseUser }).firebaseUser;
    const ticket = crypto.randomBytes(24).toString('hex');
    streamTickets.set(ticket, { uid: user.uid, expiresAt: Date.now() + 30_000 });
    res.json({ ok: true, ticket });
  });

  app.get('/api/erp/v1/inbox/stream', (req, res) => {
    pruneExpiredTickets();
    const ticket = typeof req.query.ticket === 'string' ? req.query.ticket.trim() : '';
    const record = ticket ? streamTickets.get(ticket) : undefined;
    if (!record || record.expiresAt <= Date.now()) {
      res.status(401).json({ error: 'Ticket de conexión SSE inválido o caducado.' });
      return;
    }
    streamTickets.delete(ticket);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ pending: inboxQueue.length })}\n\n`);
    inboxSseClients.add(res);
    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        inboxSseClients.delete(res);
      }
    }, 25000);
    req.on('close', () => {
      clearInterval(heartbeat);
      inboxSseClients.delete(res);
    });
  });

  // --- Protected Inbound/Outbound ERP REST API v1 ---
  app.get('/api/erp/v1/stock', requireErpApiKey, (req, res) => {
    const claseFilter = typeof req.query.clase === 'string' ? req.query.clase.toLowerCase() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    let items = summarizeMirrorStock(mirrorState.records);
    if (claseFilter === 'mp' || claseFilter === 'pt') {
      items = items.filter((i) => i.clase === claseFilter);
    }
    if (search) {
      items = items.filter((i) => i.producto.toLowerCase().includes(search));
    }
    res.json({
      ok: true,
      updatedAt: mirrorState.updatedAt,
      count: items.length,
      items,
    });
  });

  app.get('/api/erp/v1/produccion', requireErpApiKey, (req, res) => {
    const from = typeof req.query.from === 'string' ? req.query.from : '';
    const to = typeof req.query.to === 'string' ? req.query.to : '';
    const lote = typeof req.query.lote === 'string' ? req.query.lote.trim().toLowerCase() : '';
    const lim = Math.min(300, Math.max(1, Number(req.query.limit) || 100));

    const items = mirrorState.records
      .filter((r) => ['ot', 'ot_cierre', 'trazabilidad', 'pesadas'].includes(r.type))
      .filter((r) => (!from ? true : r.fecha >= from))
      .filter((r) => (!to ? true : r.fecha <= to))
      .filter((r) => (!lote ? true : String(r.lote || '').toLowerCase().includes(lote)))
      .slice(0, lim);

    res.json({
      ok: true,
      updatedAt: mirrorState.updatedAt,
      count: items.length,
      items,
    });
  });

  app.get('/api/erp/v1/lotes/:lote', requireErpApiKey, (req, res) => {
    const q = String(req.params.lote || '').trim().toLowerCase();
    if (!q || q.length > 80) {
      res.status(400).json({ error: 'Código de lote no válido.' });
      return;
    }
    const matches = (val: unknown) => {
      const s = String(val || '').trim().toLowerCase();
      return Boolean(s && (s === q || s.includes(q) || q.includes(s)));
    };
    const haciaAtras = mirrorState.records.filter(
      (r) => ['recepcion', 'recepcion_tienda'].includes(r.type) && matches(r.lote || r.loteProveedor),
    );
    const fabricaciones = mirrorState.records.filter(
      (r) =>
        ['trazabilidad', 'pesadas', 'ot_cierre'].includes(r.type) &&
        (matches(r.lote || r.loteProducto) || matches(r.lotes_mp)),
    );
    const haciaAdelante = mirrorState.records.filter(
      (r) => ['salidas', 'pedidos', 'mermas'].includes(r.type) && (matches(r.lote) || matches(r.lineas)),
    );
    res.json({
      ok: true,
      lote: req.params.lote,
      haciaAtras,
      fabricaciones,
      haciaAdelante,
    });
  });

  app.get('/api/erp/v1/calidad', requireErpApiKey, (req, res) => {
    const typeFilter = typeof req.query.type === 'string' ? req.query.type : '';
    const from = typeof req.query.from === 'string' ? req.query.from : '';
    const to = typeof req.query.to === 'string' ? req.query.to : '';
    const allowed = new Set(['temperaturas', 'temp_tienda', 'limpieza', 'limpieza_tienda', 'nc', 'gluten', 'auditoria', 'checklist']);
    const items = mirrorState.records
      .filter((r) => (typeFilter ? r.type === typeFilter : allowed.has(r.type)))
      .filter((r) => (!from ? true : r.fecha >= from))
      .filter((r) => (!to ? true : r.fecha <= to))
      .slice(0, 200);
    res.json({ ok: true, count: items.length, items });
  });

  app.post('/api/erp/v1/ordenes', requireErpApiKey, (req, res) => {
    const body = sanitizeJsonValue(req.body) as Record<string, unknown> | undefined;
    const producto = String(body?.producto || '').trim();
    const cantidad = Number(body?.cantidad);
    if (!producto || producto.length > 140 || !Number.isFinite(cantidad) || cantidad <= 0) {
      res.status(400).json({ error: 'Se requiere producto (<=140 chars) y cantidad > 0.' });
      return;
    }
    const cmd: ErpInboxCommand = {
      id: `erp_ot_${crypto.randomBytes(6).toString('hex')}`,
      kind: 'orden_trabajo',
      createdAt: new Date().toISOString(),
      source: 'erp_api',
      payload: {
        producto,
        cantidad,
        ud: body?.ud === 'kg' ? 'kg' : 'ud',
        titulo: String(body?.titulo || `OT ERP · ${producto}`).slice(0, 140),
        fecha: /^\d{4}-\d{2}-\d{2}$/.test(String(body?.fecha || ''))
          ? String(body?.fecha)
          : new Date().toISOString().slice(0, 10),
        instalacionId: String(body?.instalacionId || 'inst_ventilla').slice(0, 64),
        obs: String(body?.obs || body?.referenciaErp || 'Importada desde API ERP').slice(0, 400),
      },
    };
    inboxQueue = [cmd, ...inboxQueue].slice(0, 200);
    writeJsonAtomic(INBOX_FILE, inboxQueue);
    broadcastInboxCommand(cmd);
    res.status(201).json({ ok: true, commandId: cmd.id, status: 'queued_for_obrador' });
  });

  app.post('/api/erp/v1/recetas', requireErpApiKey, (req, res) => {
    const body = sanitizeJsonValue(req.body) as Record<string, unknown> | undefined;
    const producto = String(body?.producto || '').trim();
    const ingredientes = Array.isArray(body?.ingredientes) ? body.ingredientes : [];
    if (!producto || producto.length > 140 || !ingredientes.length) {
      res.status(400).json({ error: 'Se requiere producto e ingredientes válidos.' });
      return;
    }
    const cleanIngs = ingredientes
      .map((i) => ({
        nombre: String((i as Record<string, unknown>)?.nombre || '').trim().slice(0, 120),
        cantidadTeorica: Number((i as Record<string, unknown>)?.cantidadTeorica ?? 0),
      }))
      .filter((i) => i.nombre && Number.isFinite(i.cantidadTeorica) && i.cantidadTeorica > 0)
      .slice(0, 40);
    if (!cleanIngs.length) {
      res.status(400).json({ error: 'Ingredientes sin cantidadTeorica > 0.' });
      return;
    }
    const cmd: ErpInboxCommand = {
      id: `erp_rec_${crypto.randomBytes(6).toString('hex')}`,
      kind: 'receta',
      createdAt: new Date().toISOString(),
      source: 'erp_api',
      payload: {
        producto,
        siglas: String(body?.siglas || producto.slice(0, 4)).toUpperCase().slice(0, 12),
        pesoUnitarioG: body?.pesoUnitarioG ? Number(body.pesoUnitarioG) : undefined,
        notas: String(body?.notas || 'Sincronizada vía API REST ERP').slice(0, 400),
        ingredientes: cleanIngs,
      },
    };
    inboxQueue = [cmd, ...inboxQueue].slice(0, 200);
    writeJsonAtomic(INBOX_FILE, inboxQueue);
    broadcastInboxCommand(cmd);
    res.status(201).json({ ok: true, commandId: cmd.id, status: 'queued_for_obrador' });
  });

  app.post('/api/erp/v1/recepciones', requireErpApiKey, (req, res) => {
    const body = sanitizeJsonValue(req.body) as Record<string, unknown> | undefined;
    const producto = String(body?.producto || body?.materia || '').trim();
    const lote = String(body?.lote || '').trim();
    const cantidad = Number(body?.cantidad ?? body?.kg ?? 0);
    if (!producto || !lote || !Number.isFinite(cantidad) || cantidad <= 0) {
      res.status(400).json({ error: 'Se requiere producto, lote y cantidad > 0.' });
      return;
    }
    const cmd: ErpInboxCommand = {
      id: `erp_recp_${crypto.randomBytes(6).toString('hex')}`,
      kind: 'recepcion',
      createdAt: new Date().toISOString(),
      source: 'erp_api',
      payload: {
        producto,
        materia: producto,
        lote: lote.slice(0, 64),
        cantidad,
        kg: cantidad,
        ud: body?.ud === 'ud' ? 'ud' : 'kg',
        proveedor: String(body?.proveedor || 'ERP Externo').slice(0, 120),
        albaran: String(body?.albaran || '').slice(0, 64),
        caducidad: String(body?.caducidad || '').slice(0, 20),
        fecha: /^\d{4}-\d{2}-\d{2}$/.test(String(body?.fecha || ''))
          ? String(body?.fecha)
          : new Date().toISOString().slice(0, 10),
        obs: String(body?.obs || 'Entrada registrada desde API ERP').slice(0, 400),
      },
    };
    inboxQueue = [cmd, ...inboxQueue].slice(0, 200);
    writeJsonAtomic(INBOX_FILE, inboxQueue);
    broadcastInboxCommand(cmd);
    res.status(201).json({ ok: true, commandId: cmd.id, status: 'queued_for_obrador' });
  });

  // --- Outbound Webhook Dispatcher (App -> External ERP) ---
  app.post('/api/erp/webhook/dispatch', requireObradorMember, async (req, res) => {
    const user = (req as Request & { firebaseUser: VerifiedFirebaseUser }).firebaseUser;
    if (!checkRateLimit(`webhook:${user.uid}`, 30, 60_000)) {
      res.status(429).json({ error: 'Límite de envíos webhook alcanzado.' });
      return;
    }
    const envWebhookUrl = String(process.env.ERP_WEBHOOK_URL || '').trim();
    const reqWebhookUrl = String(req.body?.webhookUrl || '').trim();
    if (!envWebhookUrl && reqWebhookUrl && user.obradorRole !== 'admin' && user.obradorRole !== 'calidad') {
      res.status(403).json({ error: 'Solo Calidad o Dirección pueden definir URL de webhook personalizada.' });
      return;
    }
    const targetRaw = envWebhookUrl || reqWebhookUrl;
    if (!targetRaw) {
      res.status(400).json({ error: 'No hay URL de webhook ERP configurada.' });
      return;
    }
    let targetUrl: URL;
    try {
      targetUrl = await validateExternalHttpUrl(targetRaw);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'URL de webhook no permitida.' });
      return;
    }

    const eventName = String(req.body?.event || 'appcc.event').slice(0, 64);
    const bodyPayload = JSON.stringify({
      event: eventName,
      sentAt: new Date().toISOString(),
      data: sanitizeJsonValue(req.body?.data ?? {}),
    });

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-APPCC-Event': eventName,
      'X-APPCC-Timestamp': String(Date.now()),
    };
    const secret = String(process.env.ERP_WEBHOOK_SECRET || '').trim();
    if (secret) {
      headers['X-APPCC-Signature'] = crypto.createHmac('sha256', secret).update(bodyPayload).digest('hex');
    }

    try {
      const upstream = await fetch(targetUrl.toString(), {
        method: 'POST',
        headers,
        body: bodyPayload,
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      });
      res.json({ ok: upstream.ok, status: upstream.status });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Error enviando webhook ERP' });
    }
  });

  // --- Encrypted Server Vault for ERP Secrets & Odoo Connection Test ---
  app.get('/api/erp/secrets/status', requireObradorAdmin, (_req, res) => {
    const secrets = readEncryptedErpSecrets();
    res.json({
      ok: true,
      hasOdooPassword: Boolean(secrets.odooPassword),
      hasProxyToken: Boolean(secrets.proxyToken || process.env.PROXY_TOKEN),
      hasSupabaseAnonKey: Boolean(secrets.supabaseAnonKey),
      updatedAt: secrets.updatedAt || null,
      updatedBy: secrets.updatedBy || null,
    });
  });

  app.post('/api/erp/secrets', requireObradorAdmin, (req, res) => {
    const user = (req as Request & { firebaseUser: VerifiedFirebaseUser }).firebaseUser;
    const current = readEncryptedErpSecrets();
    const next: StoredErpSecrets = { ...current };

    if (req.body?.clearOdooPassword === true) {
      delete next.odooPassword;
    } else if (typeof req.body?.odooPassword === 'string' && req.body.odooPassword.trim()) {
      next.odooPassword = req.body.odooPassword.trim().slice(0, 512);
    }

    if (req.body?.clearProxyToken === true) {
      delete next.proxyToken;
    } else if (typeof req.body?.proxyToken === 'string' && req.body.proxyToken.trim()) {
      next.proxyToken = req.body.proxyToken.trim().slice(0, 512);
    }

    if (req.body?.clearSupabaseAnonKey === true) {
      delete next.supabaseAnonKey;
    } else if (typeof req.body?.supabaseAnonKey === 'string' && req.body.supabaseAnonKey.trim()) {
      next.supabaseAnonKey = req.body.supabaseAnonKey.trim().slice(0, 1024);
    }

    next.updatedAt = new Date().toISOString();
    next.updatedBy = user.email || user.uid;
    writeEncryptedErpSecrets(next);

    res.json({
      ok: true,
      hasOdooPassword: Boolean(next.odooPassword),
      hasProxyToken: Boolean(next.proxyToken || process.env.PROXY_TOKEN),
      hasSupabaseAnonKey: Boolean(next.supabaseAnonKey),
      updatedAt: next.updatedAt,
    });
  });

  app.post('/api/erp/odoo/test', requireObradorAdmin, async (req, res) => {
    const baseRaw = String(process.env.ODOO_URL || req.body?.odooUrl || '').trim().replace(/\/$/, '');
    if (!baseRaw) {
      res.status(400).json({ error: 'Indica la URL de Odoo para probar la conexión.' });
      return;
    }
    let validUrl: URL;
    try {
      validUrl = await validateExternalHttpUrl(`${baseRaw}/jsonrpc`);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'URL de Odoo bloqueada.' });
      return;
    }

    const callRpc = async (service: string, method: string, args: unknown[]) => {
      const r = await fetch(validUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'call', params: { service, method, args }, id: Date.now() }),
        redirect: 'manual',
        signal: AbortSignal.timeout(9000),
      });
      const j = (await r.json()) as { result?: unknown; error?: { message?: string; data?: { message?: string } } };
      if (!r.ok || j.error) {
        throw new Error(j.error?.data?.message || j.error?.message || `Error RPC Odoo HTTP ${r.status}`);
      }
      return j.result;
    };

    try {
      const versionInfo = (await callRpc('common', 'version', [])) as { server_version?: string } | null;
      const odooDb = String(req.body?.odooDb || '').trim();
      const odooUser = String(req.body?.odooUser || '').trim();
      const secrets = readEncryptedErpSecrets();
      const odooPassword = String(req.body?.odooPassword || secrets.odooPassword || '').trim();

      let authenticatedUid: number | null = null;
      if (odooDb && odooUser && odooPassword) {
        const uidRes = await callRpc('common', 'authenticate', [odooDb, odooUser, odooPassword, {}]);
        if (!uidRes || typeof uidRes !== 'number') {
          res.status(401).json({
            error: `Servidor Odoo accesible (${versionInfo?.server_version || 'RPC OK'}), pero las credenciales de ${odooDb} fueron rechazadas.`,
          });
          return;
        }
        authenticatedUid = uidRes;
      }

      res.json({
        ok: true,
        serverVersion: versionInfo?.server_version || 'Desconocida',
        authenticated: Boolean(authenticatedUid),
        uid: authenticatedUid,
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'No se pudo conectar con Odoo' });
    }
  });

  // --- Hardened Odoo JSON-RPC Proxy & BOM Importer (Restricted to Calidad / Dirección) ---
  app.get('/api/odoo-proxy', requireObradorMember, (_req, res) => {
    res.json({
      ok: true,
      service: 'odoo-proxy',
      hasOdooUrl: Boolean(process.env.ODOO_URL && process.env.ODOO_URL.trim()),
    });
  });

  app.post('/api/odoo-proxy', async (req, res) => {
    const storedSecrets = readEncryptedErpSecrets();
    const expectedToken = String(process.env.PROXY_TOKEN || storedSecrets.proxyToken || '').trim();
    if (expectedToken) {
      const provided = String(req.headers['x-appcc-proxy-token'] || '').trim();
      if (!provided || !timingSafeStrEqual(provided, expectedToken)) {
        res.status(401).json({ error: 'Token de proxy no válido' });
        return;
      }
    } else {
      const fbUser = await verifyFirebaseBearerToken(req);
      if (!fbUser) {
        res.status(401).json({ error: 'Se requiere sesión autorizada para usar el puente Odoo.' });
        return;
      }
      const membership = await fetchObradorMemberRole(fbUser);
      if (!membership.active || (membership.role !== 'admin' && membership.role !== 'calidad')) {
        res.status(403).json({ error: 'Puente Odoo reservado a Calidad o Dirección.' });
        return;
      }
    }

    const customBase = typeof req.headers['x-odoo-target'] === 'string' ? req.headers['x-odoo-target'] : '';
    const baseRaw = String(process.env.ODOO_URL || customBase || '').trim().replace(/\/$/, '');
    if (!baseRaw) {
      res.status(400).json({ error: 'Falta configurar ODOO_URL en el servidor o URL pública de Odoo.' });
      return;
    }

    let validUrl: URL;
    try {
      validUrl = await validateExternalHttpUrl(`${baseRaw}/jsonrpc`);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'URL de Odoo bloqueada.' });
      return;
    }

    try {
      const upstream = await fetch(validUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(sanitizeJsonValue(req.body ?? {})),
        redirect: 'manual',
        signal: AbortSignal.timeout(10000),
      });
      const text = await upstream.text();
      res.status(upstream.status).setHeader('Content-Type', 'application/json').send(text);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.status(502).json({ error: `Error conectando con Odoo: ${message}` });
    }
  });

  app.post('/api/erp/odoo/sync-bom', requireObradorAdmin, async (req, res) => {
    const storedSecrets = readEncryptedErpSecrets();
    const baseRaw = String(process.env.ODOO_URL || req.body?.odooUrl || '').trim().replace(/\/$/, '');
    const odooDb = String(req.body?.odooDb || '').trim();
    const odooUser = String(req.body?.odooUser || '').trim();
    const odooPassword = String(req.body?.odooPassword || storedSecrets.odooPassword || '').trim();

    if (!baseRaw || !odooDb || !odooUser || !odooPassword) {
      res.status(400).json({ error: 'Faltan URL de Odoo, base de datos, usuario o contraseña/API key.' });
      return;
    }

    let validUrl: URL;
    try {
      validUrl = await validateExternalHttpUrl(`${baseRaw}/jsonrpc`);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'URL de Odoo no permitida.' });
      return;
    }

    const callRpc = async (service: string, method: string, args: unknown[]) => {
      const r = await fetch(validUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'call', params: { service, method, args }, id: Date.now() }),
        redirect: 'manual',
        signal: AbortSignal.timeout(10000),
      });
      const j = (await r.json()) as { result?: unknown; error?: { message?: string; data?: { message?: string } } };
      if (!r.ok || j.error) {
        throw new Error(j.error?.data?.message || j.error?.message || `Error RPC Odoo HTTP ${r.status}`);
      }
      return j.result;
    };

    try {
      const uidNum = await callRpc('common', 'authenticate', [odooDb, odooUser, odooPassword, {}]);
      if (!uidNum || typeof uidNum !== 'number') {
        res.status(401).json({ error: 'Credenciales de Odoo rechazadas.' });
        return;
      }

      const boms = (await callRpc('object', 'execute_kw', [
        odooDb,
        uidNum,
        odooPassword,
        'mrp.bom',
        'search_read',
        [[['active', '=', true]]],
        { fields: ['id', 'product_tmpl_id', 'product_qty', 'bom_line_ids'], limit: 60 },
      ])) as Array<{
        id: number;
        product_tmpl_id?: [number, string];
        product_qty?: number;
        bom_line_ids?: number[];
      }>;

      const allLineIds = boms.flatMap((b) => b.bom_line_ids || []).slice(0, 500);
      const linesById = new Map<number, { product_id?: [number, string]; product_qty?: number }>();

      if (allLineIds.length > 0) {
        const lines = (await callRpc('object', 'execute_kw', [
          odooDb,
          uidNum,
          odooPassword,
          'mrp.bom.line',
          'search_read',
          [[['id', 'in', allLineIds]]],
          { fields: ['id', 'product_id', 'product_qty'], limit: 500 },
        ])) as Array<{ id: number; product_id?: [number, string]; product_qty?: number }>;
        for (const ln of lines) linesById.set(ln.id, ln);
      }

      const recipes = boms
        .map((b) => {
          const prodName = String(b.product_tmpl_id?.[1] || `BOM #${b.id}`).trim();
          const ings = (b.bom_line_ids || [])
            .map((lid) => linesById.get(lid))
            .filter(Boolean)
            .map((ln) => ({
              nombre: String(ln!.product_id?.[1] || 'Ingrediente').trim(),
              cantidadTeorica: Number(ln!.product_qty || 0),
            }))
            .filter((i) => i.nombre && i.cantidadTeorica > 0);
          if (!ings.length) return null;
          return {
            id: `odoo_bom_${b.id}`,
            producto: prodName,
            siglas:
              prodName
                .replace(/[^a-zA-Z0-9]/g, '')
                .slice(0, 4)
                .toUpperCase() || 'ODOO',
            activo: true,
            origenErp: 'odoo' as const,
            notas: `Importado desde Odoo BOM #${b.id}`,
            ingredientes: ings,
          };
        })
        .filter(Boolean);

      res.json({ ok: true, imported: recipes.length, recipes });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Error sincronizando BOM de Odoo' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`APPCC Obrador Ventilla server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
