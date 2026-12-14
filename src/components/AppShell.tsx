import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BarChart3,
  BookOpen,
  Building2,
  CalendarClock,
  CheckSquare,
  ClipboardList,
  Cloud,
  CloudOff,
  Database,
  Droplets,
  FileSpreadsheet,
  GraduationCap,
  History,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  Monitor,
  Package,
  PackageCheck,
  Scale,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  TabletSmartphone,
  Thermometer,
  Trash2,
  Truck,
  Users,
  Warehouse,
  Wrench,
  X,
} from 'lucide-react';
import { MOD_META } from '../data/seed';
import { useAppcc } from '../context/AppccContext';
import { ModuleId } from '../types/appcc';
import { RolePolicy } from '../services/domain';
import { PWAInstallButton } from './ui/PWAInstallButton';
import { OfflineIndicator } from './ui/OfflineIndicator';

const MOD_ICONS: Record<ModuleId, React.ComponentType<{ className?: string }>> = {
  dashboard: BarChart3,
  prod_supervision: ClipboardList,
  alertas: AlertTriangle,
  temperaturas: Thermometer,
  temp_tienda: Thermometer,
  limpieza: Sparkles,
  limpieza_tienda: Sparkles,
  checklist: CheckSquare,
  trazabilidad: PackageCheck,
  pesadas: Scale,
  recetario: BookOpen,
  ot: ClipboardList,
  stock: Warehouse,
  stock_min: Archive,
  stock_seg: ShieldCheck,
  caducidades: CalendarClock,
  pedidos: Package,
  recepcion: Truck,
  salidas: Truck,
  inv_tienda: Warehouse,
  recepcion_tienda: PackageCheck,
  mermas: Trash2,
  gluten: ShieldAlert,
  nc: AlertTriangle,
  proveedores: Building2,
  agua: Droplets,
  plagas: ShieldAlert,
  formacion: GraduationCap,
  auditoria: CheckSquare,
  informes: FileSpreadsheet,
  equipos: Wrench,
  instalaciones: Building2,
  recetas: BookOpen,
  trabajadores: Users,
  limites_config: Sliders,
  alertas_config: AlertTriangle,
  erp_config: Settings2,
  modificaciones: Settings2,
  audit_log: History,
  backup_local: Database,
  chat: MessageSquare,
};

const GROUP_LABELS: Record<'control' | 'produccion' | 'logistica' | 'calidad' | 'admin', string> = {
  control: 'Control diario',
  produccion: 'Producción y escandallos',
  logistica: 'Stock y logística',
  calidad: 'Calidad APPCC',
  admin: 'Configuración y catálogos',
};

const SHORT_DOCK_LABELS: Partial<Record<ModuleId, string>> = {
  dashboard: 'Panel',
  prod_supervision: 'Obrador',
  temperaturas: 'Frío',
  temp_tienda: 'Frío',
  limpieza: 'Limpieza',
  limpieza_tienda: 'Limpieza',
  trazabilidad: 'Lotes FIFO',
  ot: 'Órdenes',
  recepcion: 'Recepción',
  recepcion_tienda: 'Recepción',
  salidas: 'Salidas',
  stock: 'Stock',
  inv_tienda: 'Inventario',
  mermas: 'Mermas',
  checklist: 'Checklist',
  alertas: 'Alertas',
  nc: 'Incidencias',
};

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    db,
    session,
    activeMod,
    setActiveMod,
    logout,
    switchSessionInstalacion,
    deviceMode,
    setDeviceMode,
    touchMode,
    kioskLockMinutes,
    setKioskLockMinutes,
    cloudStatus,
    signInCloud,
    flushCloudOutbox,
  } = useAppcc();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const openAlertsCount = db.records.filter((r) => r.type === 'nc' && r.estado !== 'Cerrada').length;
  const activeInsts = db.instalaciones.filter((i) => i.active);
  const canSwitchInst = RolePolicy.isCalidad(session);

  const dockMods = useMemo(() => {
    if (!session) return [] as ModuleId[];
    const preferredOrder: ModuleId[] = [
      'dashboard',
      'prod_supervision',
      'temperaturas',
      'temp_tienda',
      'limpieza',
      'limpieza_tienda',
      'trazabilidad',
      'ot',
      'recepcion',
      'recepcion_tienda',
      'stock',
      'inv_tienda',
      'alertas',
      'checklist',
    ];
    const picked: ModuleId[] = [];
    for (const id of preferredOrder) {
      if (session.mods.includes(id) && !picked.includes(id)) {
        picked.push(id);
      }
      if (picked.length === 3) break;
    }
    for (const id of session.mods) {
      if (picked.length === 3) break;
      if (!picked.includes(id)) picked.push(id);
    }
    return picked;
  }, [session]);

  if (!session) return null;

  const groupedMods = (['control', 'produccion', 'logistica', 'calidad', 'admin'] as const)
    .map((group) => ({
      group,
      label: GROUP_LABELS[group],
      items: session.mods.filter((id) => MOD_META[id]?.group === group),
    }))
    .filter((g) => g.items.length > 0);

  const currentMeta = MOD_META[activeMod];

  const navContent = (
    <div className="flex h-full flex-col bg-white border-r border-stone-200">
      <div className="flex items-center gap-3 px-4 py-4 border-b border-stone-200">
        <img
          src="/assets/aistudio/logo_275345d6.jpg"
          alt="La Oriental"
          referrerPolicy="no-referrer"
          className="h-10 w-10 rounded-full object-cover border border-stone-200 shrink-0"
        />
        <div className="min-w-0">
          <div className="text-sm font-bold text-zinc-900 truncate">Obrador Ventilla</div>
          <div className="text-xs text-zinc-500 truncate">{session.label}</div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {groupedMods.map((section) => (
          <div key={section.group}>
            <div className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              {section.label}
            </div>
            <div className="space-y-1">
              {section.items.map((modId) => {
                const meta = MOD_META[modId];
                const Icon = MOD_ICONS[modId] || ClipboardList;
                const active = activeMod === modId;
                const badgeCount = modId === 'alertas' || modId === 'nc' ? openAlertsCount : 0;
                return (
                  <button
                    key={modId}
                    type="button"
                    onClick={() => {
                      setActiveMod(modId);
                      setMobileNavOpen(false);
                    }}
                    className={`touch-press w-full flex items-center justify-between gap-2.5 rounded-xl px-3 text-left transition-colors ${
                      touchMode ? 'min-h-[48px] py-2.5 text-sm' : 'min-h-[40px] py-2 text-sm'
                    } ${
                      active
                        ? 'bg-[#FDF2F6] text-[#7C2D50] font-semibold'
                        : 'text-zinc-700 hover:bg-stone-100/80 hover:text-zinc-900'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#7C2D50]' : 'text-zinc-400'}`} />
                      <span className="truncate">{meta.label}</span>
                    </span>
                    {badgeCount > 0 && (
                      <span className="font-mono text-xs font-semibold tabular-nums text-rose-700">
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-stone-200 p-3 space-y-2.5">
        {/* Multi-device Touch / PC mode switch */}
        <div className="rounded-xl border border-stone-200 bg-stone-50 p-1 grid grid-cols-3 gap-1">
          {(
            [
              ['auto', 'Auto'],
              ['touch', 'Táctil'],
              ['desktop', 'PC'],
            ] as const
          ).map(([m, lbl]) => {
            const isSel = deviceMode === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => setDeviceMode(m)}
                className={`touch-compact h-8 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                  isSel ? 'bg-white text-[#7C2D50] border border-stone-200' : 'text-zinc-500 hover:text-zinc-800'
                }`}
              >
                {m === 'touch' && <TabletSmartphone className="h-3 w-3" />}
                {m === 'desktop' && <Monitor className="h-3 w-3" />}
                <span>{lbl}</span>
              </button>
            );
          })}
        </div>

        {/* Kiosk auto-lock timeout */}
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-[11px] font-medium text-zinc-500">Bloqueo kiosk</span>
          <select
            aria-label="Bloqueo automático por inactividad"
            value={kioskLockMinutes}
            onChange={(e) => setKioskLockMinutes(Number(e.target.value) as 0 | 5 | 10 | 15)}
            className="h-7 rounded-lg border border-stone-200 bg-white px-2 text-[11px] font-semibold text-zinc-700 focus:border-[#7C2D50] focus:outline-none"
          >
            <option value={0}>Desactivado</option>
            <option value={5}>5 min</option>
            <option value={10}>10 min</option>
            <option value={15}>15 min</option>
          </select>
        </div>

        <PWAInstallButton />

        <div className="px-2 space-y-1.5">
          <div className="text-xs font-semibold text-zinc-900 truncate">{session.operario}</div>
          <div className="text-[11px] text-zinc-500 truncate">{session.instalacionName}</div>
          {cloudStatus.authorized ? (
            <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-800 pt-0.5">
              <span className="inline-flex items-center gap-1 min-w-0 truncate">
                <Cloud className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                <span className="truncate">{cloudStatus.userEmail || 'Nube activa'}</span>
              </span>
              {cloudStatus.pendingOutbox > 0 && (
                <button
                  type="button"
                  onClick={() => void flushCloudOutbox()}
                  className="touch-compact rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900 shrink-0"
                >
                  Subir {cloudStatus.pendingOutbox}
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void signInCloud().catch(() => {})}
              className="touch-compact inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#7C2D50] hover:underline pt-0.5"
            >
              <CloudOff className="h-3.5 w-3.5 shrink-0" />
              <span>Conectar nube Google</span>
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={logout}
          className="touch-press w-full min-h-[44px] rounded-xl border border-stone-200 px-3 text-xs font-semibold text-zinc-700 hover:bg-stone-50 flex items-center justify-center gap-2"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Cambiar operario</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#FAF8F9] text-zinc-900">
      {/* Desktop & Wide Tablet Sidebar */}
      <aside className="hidden lg:block w-68 shrink-0 sticky top-0 h-screen no-print">
        {navContent}
      </aside>

      {/* Mobile / Touch Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-zinc-950/40 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative z-10 w-80 max-w-[88vw] h-full">
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="touch-compact absolute right-3 top-3.5 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-zinc-500 hover:bg-stone-100"
              aria-label="Cerrar menú"
            >
              <X className="h-5 w-5" />
            </button>
            {navContent}
          </div>
        </div>
      )}

      {/* Main workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <OfflineIndicator pendingCount={cloudStatus.pendingOutbox} />
        <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white/95 backdrop-blur border-b border-stone-200 px-3 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-stone-200 text-zinc-700 hover:bg-stone-50 touch-press"
              aria-label="Abrir navegación"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="hidden sm:flex items-center gap-1.5 text-xs text-zinc-500 truncate">
                <span>{session.instalacionName}</span>
                <span>/</span>
                <span>{session.label}</span>
                <span>/</span>
                <span className="font-medium text-zinc-900">{currentMeta?.label}</span>
              </div>
              <h2 className="text-sm sm:text-lg font-bold text-zinc-900 truncate">
                {currentMeta?.label}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {canSwitchInst && activeInsts.length > 1 && (
              <select
                value={session.instalacionId}
                onChange={(e) => switchSessionInstalacion(e.target.value)}
                aria-label="Cambiar instalación activa"
                className="h-10 rounded-xl border border-stone-200 bg-white px-2.5 text-xs font-medium text-zinc-700 focus:border-[#7C2D50] focus:outline-none hidden md:block"
              >
                {activeInsts.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            )}

            {cloudStatus.pendingOutbox > 0 ? (
              <button
                type="button"
                onClick={() => void flushCloudOutbox()}
                className="touch-press h-10 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap flex items-center gap-1.5"
              >
                <Cloud className="h-3.5 w-3.5" />
                <span className="tabular-nums">Subir {cloudStatus.pendingOutbox}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (cloudStatus.authorized) {
                    if (session.mods.includes('erp_config')) setActiveMod('erp_config');
                  } else {
                    void signInCloud().catch(() => {});
                  }
                }}
                title={cloudStatus.lastError || cloudStatus.userEmail || 'Conectar sincronización en la nube'}
                className={`touch-press h-10 rounded-xl border px-3 text-xs font-semibold whitespace-nowrap hidden sm:flex items-center gap-1.5 transition-colors ${
                  cloudStatus.authorized
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100/70'
                    : 'border-stone-200 bg-white text-zinc-700 hover:bg-stone-50'
                }`}
              >
                {cloudStatus.authorized ? (
                  <Cloud className="h-3.5 w-3.5 text-emerald-700" />
                ) : (
                  <CloudOff className="h-3.5 w-3.5 text-zinc-400" />
                )}
                <span>{cloudStatus.authorized ? 'Nube' : 'Conectar nube'}</span>
              </button>
            )}

            {session.mods.includes('alertas') && (
              <button
                type="button"
                onClick={() => setActiveMod('alertas')}
                className={`touch-press h-10 rounded-xl border px-3 text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                  openAlertsCount > 0
                    ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100/70'
                    : 'border-stone-200 bg-white text-zinc-700 hover:bg-stone-50'
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span className="tabular-nums">{openAlertsCount} alertas</span>
              </button>
            )}

            <button
              type="button"
              onClick={logout}
              className="touch-press h-10 rounded-xl border border-stone-200 bg-white px-3 text-xs font-semibold text-zinc-700 hover:bg-stone-50 whitespace-nowrap"
            >
              Salir
            </button>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-6 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Thumb-Zone Bottom Dock for Phones & Touch Tablets (< lg) */}
      <nav
        aria-label="Acceso rápido táctil"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-stone-200 pb-safe no-print"
      >
        <div className="grid grid-cols-4 items-center h-14 px-1">
          {dockMods.map((modId) => {
            const Icon = MOD_ICONS[modId] || ClipboardList;
            const active = activeMod === modId;
            const shortLabel = SHORT_DOCK_LABELS[modId] || MOD_META[modId]?.label || modId;
            return (
              <button
                key={modId}
                type="button"
                onClick={() => setActiveMod(modId)}
                className={`touch-compact touch-press flex flex-col items-center justify-center h-12 rounded-xl transition-colors ${
                  active ? 'text-[#7C2D50]' : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'stroke-[2.25]' : ''}`} />
                <span className={`text-[11px] leading-tight mt-0.5 truncate max-w-[78px] ${active ? 'font-bold' : 'font-medium'}`}>
                  {shortLabel}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="touch-compact touch-press flex flex-col items-center justify-center h-12 rounded-xl text-zinc-600 hover:text-zinc-900"
          >
            <LayoutGrid className="h-5 w-5" />
            <span className="text-[11px] font-medium leading-tight mt-0.5">Módulos</span>
          </button>
        </div>
      </nav>
    </div>
  );
};
