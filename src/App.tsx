import React from 'react';
import { AlertTriangle, CheckCircle2, X, XCircle } from 'lucide-react';
import { AppccProvider, useAppcc } from './context/AppccContext';
import { LoginView } from './components/LoginView';
import { AppShell } from './components/AppShell';
import { DashboardModule } from './components/modules/DashboardModule';
import { TemperaturasModule } from './components/modules/TemperaturasModule';
import { LimpiezaModule } from './components/modules/LimpiezaModule';
import { TrazabilidadModule } from './components/modules/TrazabilidadModule';
import { OrdenesTrabajoModule } from './components/modules/OrdenesTrabajoModule';
import { StockModule } from './components/modules/StockModule';
import { LogisticaModule } from './components/modules/LogisticaModule';
import { CalidadModule } from './components/modules/CalidadModule';
import { AdminModule } from './components/modules/AdminModule';
import { ErrorBoundary } from './components/ui/ErrorBoundary';

const ToastOverlay: React.FC = () => {
  const { toasts, dismissToast } = useAppcc();
  if (!toasts.length) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-5 right-4 z-[60] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-lg ${
            t.variant === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-900'
              : t.variant === 'warn'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          {t.variant === 'error' ? (
            <XCircle className="h-4 w-4 text-rose-600 mt-0.5 shrink-0" />
          ) : t.variant === 'warn' ? (
            <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
          )}
          <span className="flex-1 text-xs font-medium">{t.message}</span>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            className="text-zinc-500 hover:text-zinc-800"
            aria-label="Cerrar aviso"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};

const ActiveModuleRouter: React.FC = () => {
  const { activeMod } = useAppcc();

  switch (activeMod) {
    case 'dashboard':
      return <DashboardModule mode="dashboard" />;
    case 'prod_supervision':
      return <DashboardModule mode="prod_supervision" />;
    case 'temperaturas':
      return <TemperaturasModule isTienda={false} />;
    case 'temp_tienda':
      return <TemperaturasModule isTienda={true} />;
    case 'limpieza':
      return <LimpiezaModule isTienda={false} />;
    case 'limpieza_tienda':
      return <LimpiezaModule isTienda={true} />;
    case 'trazabilidad':
      return <TrazabilidadModule initialTab="trazabilidad" />;
    case 'pesadas':
      return <TrazabilidadModule initialTab="pesadas" />;
    case 'recetario':
      return <TrazabilidadModule initialTab="recetario" />;
    case 'ot':
      return <OrdenesTrabajoModule />;
    case 'stock':
      return <StockModule mode="stock" />;
    case 'stock_min':
      return <StockModule mode="stock_min" />;
    case 'stock_seg':
      return <StockModule mode="stock_seg" />;
    case 'caducidades':
      return <StockModule mode="caducidades" />;
    case 'inv_tienda':
      return <StockModule mode="inv_tienda" />;
    case 'mermas':
      return <StockModule mode="mermas" />;
    case 'recepcion':
      return <LogisticaModule mode="recepcion" />;
    case 'recepcion_tienda':
      return <LogisticaModule mode="recepcion_tienda" />;
    case 'salidas':
      return <LogisticaModule mode="salidas" />;
    case 'pedidos':
      return <LogisticaModule mode="pedidos" />;
    case 'alertas':
      return <CalidadModule mode="alertas" />;
    case 'nc':
      return <CalidadModule mode="nc" />;
    case 'checklist':
      return <CalidadModule mode="checklist" />;
    case 'gluten':
      return <CalidadModule mode="gluten" />;
    case 'proveedores':
      return <CalidadModule mode="proveedores" />;
    case 'agua':
      return <CalidadModule mode="agua" />;
    case 'plagas':
      return <CalidadModule mode="plagas" />;
    case 'formacion':
      return <CalidadModule mode="formacion" />;
    case 'auditoria':
      return <CalidadModule mode="auditoria" />;
    case 'informes':
      return <CalidadModule mode="informes" />;
    case 'modificaciones':
    case 'equipos':
    case 'instalaciones':
    case 'recetas':
    case 'trabajadores':
    case 'limites_config':
    case 'alertas_config':
    case 'erp_config':
    case 'audit_log':
    case 'backup_local':
    case 'chat':
      return <AdminModule mode={activeMod} />;
    default:
      return <DashboardModule mode="dashboard" />;
  }
};

const MainGate: React.FC = () => {
  const { ready, session } = useAppcc();

  if (!ready) {
    return (
      <div className="min-h-screen bg-[#FAF9F7] flex items-center justify-center text-sm text-zinc-600">
        Cargando base APPCC del obrador…
      </div>
    );
  }

  if (!session) {
    return <LoginView />;
  }

  return (
    <AppShell>
      <ActiveModuleRouter />
    </AppShell>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppccProvider>
        <MainGate />
        <ToastOverlay />
      </AppccProvider>
    </ErrorBoundary>
  );
}
