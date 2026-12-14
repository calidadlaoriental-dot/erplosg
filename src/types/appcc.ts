export type RoleId =
  | 'produccion'
  | 'logistica'
  | 'limpieza'
  | 'tiendas'
  | 'resp_calidad'
  | 'resp_produccion'
  | 'inspector'
  | 'direccion';

export type ModuleId =
  | 'dashboard'
  | 'prod_supervision'
  | 'alertas'
  | 'temperaturas'
  | 'temp_tienda'
  | 'limpieza'
  | 'limpieza_tienda'
  | 'checklist'
  | 'trazabilidad'
  | 'pesadas'
  | 'recetario'
  | 'ot'
  | 'stock'
  | 'stock_min'
  | 'stock_seg'
  | 'caducidades'
  | 'pedidos'
  | 'recepcion'
  | 'salidas'
  | 'inv_tienda'
  | 'recepcion_tienda'
  | 'mermas'
  | 'gluten'
  | 'nc'
  | 'proveedores'
  | 'agua'
  | 'plagas'
  | 'formacion'
  | 'auditoria'
  | 'informes'
  | 'equipos'
  | 'instalaciones'
  | 'recetas'
  | 'trabajadores'
  | 'limites_config'
  | 'alertas_config'
  | 'erp_config'
  | 'modificaciones'
  | 'audit_log'
  | 'backup_local'
  | 'chat';

export type RecordType =
  | 'temperaturas'
  | 'temp_tienda'
  | 'limpieza'
  | 'limpieza_tienda'
  | 'checklist'
  | 'trazabilidad'
  | 'pesadas'
  | 'ot'
  | 'ot_cierre'
  | 'stock_mov'
  | 'stock_min'
  | 'stock_seg'
  | 'pedidos'
  | 'recepcion'
  | 'salidas'
  | 'inv_tienda'
  | 'recepcion_tienda'
  | 'mermas'
  | 'gluten'
  | 'nc'
  | 'proveedores'
  | 'agua'
  | 'plagas'
  | 'formacion'
  | 'auditoria'
  | 'equipos'
  | 'chat'
  | 'audit_log';

export interface DeptSeed {
  id: RoleId;
  label: string;
  description: string;
  readOnly?: boolean;
  mods: ModuleId[];
}

export interface ModuleMeta {
  id?: ModuleId;
  label: string;
  hint: string;
  group: 'control' | 'produccion' | 'logistica' | 'calidad' | 'admin';
}

export interface SessionState {
  id: RoleId;
  label: string;
  readOnly?: boolean;
  operario: string;
  workerId: string;
  instalacionId: string;
  instalacionName: string;
  mods: ModuleId[];
  loginAt: string;
}

export interface Instalacion {
  id: string;
  name: string;
  code: string;
  tipo: 'obrador' | 'tienda' | 'almacen';
  direccion?: string;
  active: boolean;
  createdAt: string;
}

export type CleaningFrequency = 'turno' | 'diaria' | 'semanal' | 'mensual';
export type CalibrationFrequency = 'semanal' | 'mensual' | 'trimestral' | 'anual';

export interface EquipoFrio {
  id: string;
  instalacionId: string;
  name: string;
  tipo: string;
  tempMin?: number | null;
  tempMax?: number | null;
  patronCalibracion?: string;
  frecuenciaCalibracion?: CalibrationFrequency;
  notas?: string;
  active: boolean;
  updatedAt?: string;
}

export interface Worker {
  id: string;
  nombre: string;
  deptos: RoleId[];
  instalacionId?: string | null;
  pinHash: string;
  activo: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type PinVaultMap = Record<string, string>;

export interface IngredienteReceta {
  nombre: string;
  cantidadTeorica: number;
}

export interface Receta {
  id: string;
  producto: string;
  siglas: string;
  pesoUnitarioG?: number;
  activo: boolean;
  notas?: string;
  alergenos?: string[];
  origenErp?: 'manual' | 'odoo' | 'rest_api';
  ingredientes: IngredienteReceta[];
  updatedAt?: string;
}

export interface TempLimitRule {
  id: string;
  match: string;
  min: number;
  max: number;
  label: string;
  active: boolean;
}

export interface LimitsConfig {
  temp: TempLimitRule[];
  pesadaPct: number;
  updatedAt?: string;
}

export interface AlertConfig {
  enabled: boolean;
  tempOutOfRange: boolean;
  limpiezaNoOk: boolean;
  recepcionNoConforme: boolean;
  pesadaDesvio: boolean;
  pesadaDesvioPct: number;
  glutenNoOk: boolean;
  stockMin: boolean;
  stockSeg: boolean;
  caducidad: boolean;
  caducidadWarnDays: number;
  proveedorCert: boolean;
  assignTo: string;
  updatedAt?: string;
}

export interface ErpConfig {
  provider: 'odoo' | 'rest_api' | 'custom';
  enabled: boolean;
  baseUrl: string;
  proxyToken: string;
  odooDb: string;
  odooUser: string;
  odooPassword: string;
  cloudMode?: 'firestore_live' | 'server_sse' | 'supabase' | 'hybrid';
  webhookEnabled?: boolean;
  webhookUrl?: string;
  webhookEvents?: string[];
  supabaseSyncEnabled: boolean;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseAuthEmail?: string;
  lastSyncAt?: string;
}

export interface CloudSyncStatus {
  authReady: boolean;
  connected: boolean;
  authorized: boolean;
  userEmail: string | null;
  userUid: string | null;
  memberRole: string | null;
  mode: 'firestore_live' | 'offline_local';
  pendingOutbox: number;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface AmendmentEntry {
  ts: string;
  por: string;
  dept: string;
  motivo: string;
  antes: Record<string, unknown>;
  despues: Record<string, unknown>;
}

export interface AppccRecord {
  id: string;
  type: RecordType;
  ts: number;
  fecha: string;
  hora?: string;
  instalacionId?: string;
  instalacionName?: string;
  registradoPor: string;
  deptId?: string;
  // 1st signature (operator)
  firmadoPor?: string;
  firmaTs?: string;
  firmaOk?: boolean;
  // 2nd signature (Calidad verification)
  verified?: boolean;
  verifiedBy?: string;
  firmaCalidadPor?: string;
  firmaCalidadTs?: string;
  firmaCalidadOk?: boolean;
  verifyNote?: string;
  // Amendments
  modificaciones?: AmendmentEntry[];
  // Generic & domain fields
  [key: string]: unknown;
}

export interface FifoPlanLine {
  nombre: string;
  kgRecetaBase: number;
  kgNecesario: number;
  kgReal: number | null;
  lote: string | null;
  caducidad: string | null;
  esAgua: boolean;
  missingLot: boolean;
  desvioPct?: number | null;
}

export interface FifoPlan {
  scale: number;
  baseSum: number;
  kgReal: number;
  lineas: FifoPlanLine[];
  lotesResumen: string;
}

export interface FifoValidation {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

export interface ExpiryRow {
  id: string;
  producto: string;
  lote: string;
  caducidad: string | null;
  fechaEntrada: string | null;
  cantidad: number | null;
  source: string;
  status: 'caducado' | 'proximo' | 'sin_fecha' | 'ok';
  daysLeft: number | null;
  statusLabel: string;
}

export interface StockSummaryRow {
  producto: string;
  balance: number;
  ud: string;
  movs: number;
  clase: 'mp' | 'pt' | '';
}

export interface LotSearchResult {
  query: string;
  haciaAtras: AppccRecord[];
  fabricaciones: AppccRecord[];
  haciaAdelante: AppccRecord[];
  resumen: string;
}

export interface AppccDatabaseState {
  instalaciones: Instalacion[];
  equipos: EquipoFrio[];
  zonasByInst: Record<string, string[]>;
  zonasScheduleByInst?: Record<string, Record<string, CleaningFrequency>>;
  workers: Worker[];
  recetas: Receta[];
  limits: LimitsConfig;
  alertConfig: AlertConfig;
  erpConfig: ErpConfig;
  records: AppccRecord[];
}
