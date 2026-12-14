import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Cloud,
  CloudOff,
  Delete,
  Lock,
  Monitor,
  RefreshCw,
  ShieldCheck,
  TabletSmartphone,
} from 'lucide-react';
import { DEPT_SEEDS } from '../data/seed';
import { useAppcc } from '../context/AppccContext';
import { RoleId } from '../types/appcc';
import { PWAInstallButton } from './ui/PWAInstallButton';
import { OfflineIndicator } from './ui/OfflineIndicator';

export const LoginView: React.FC = () => {
  const {
    db,
    loginWithPin,
    loginCalidadFromAuthorizedCloud,
    notify,
    deviceMode,
    setDeviceMode,
    touchMode,
    cloudStatus,
    isCloudCalidadAuthorized,
    signInCloud,
    signOutCloud,
    flushCloudOutbox,
  } = useAppcc();
  const [cloudBusy, setCloudBusy] = useState(false);
  const activeInsts = db.instalaciones.filter((i) => i.active);
  const [selectedDept, setSelectedDept] = useState<RoleId>('produccion');
  const [selectedInst, setSelectedInst] = useState<string>(activeInsts[0]?.id || 'inst_ventilla');
  const [pin, setPin] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const deptObj = DEPT_SEEDS.find((d) => d.id === selectedDept)!;

  async function handleLogin(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setErrorMsg('');
    setBusy(true);
    try {
      await loginWithPin(selectedDept, pin, selectedInst);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error de acceso';
      setErrorMsg(msg);
      setPin('');
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleCloudCalidadAccess() {
    setErrorMsg('');
    setBusy(true);
    try {
      await loginCalidadFromAuthorizedCloud(selectedInst);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error de acceso Calidad';
      setErrorMsg(msg);
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  function appendDigit(digit: string) {
    if (pin.length >= 6) return;
    setPin((p) => p + digit);
    setErrorMsg('');
  }

  return (
    <div className="min-h-screen bg-[#FAF8F9] flex flex-col">
      <OfflineIndicator pendingCount={cloudStatus.pendingOutbox} />
      <div className="flex-1 flex flex-col justify-center py-5 sm:py-8 px-3 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-6xl space-y-4">
        {/* Multi-device mode & shared cloud selector bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <div className="flex flex-wrap items-center gap-2">
            <PWAInstallButton compact />
            <span className="text-xs text-zinc-500">
              Interfaz · {touchMode ? 'Terminal táctil activo' : 'Modo escritorio'}
            </span>
            {cloudStatus.authorized ? (
              <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs text-emerald-900">
                <Cloud className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                <span className="font-medium truncate max-w-[200px]">
                  Nube: {cloudStatus.userEmail || 'Conectado'}
                </span>
                {cloudStatus.pendingOutbox > 0 && (
                  <button
                    type="button"
                    onClick={() => void flushCloudOutbox()}
                    className="touch-compact rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-200"
                  >
                    Subir {cloudStatus.pendingOutbox}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void signOutCloud()}
                  className="touch-compact text-[11px] font-semibold text-emerald-800 underline hover:text-emerald-950"
                >
                  Salir
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={cloudBusy}
                onClick={async () => {
                  setCloudBusy(true);
                  try {
                    await signInCloud();
                  } catch {
                    // toast already notified
                  } finally {
                    setCloudBusy(false);
                  }
                }}
                className="touch-compact min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-stone-50"
              >
                {cloudBusy ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#7C2D50]" />
                ) : (
                  <CloudOff className="h-3.5 w-3.5 text-zinc-400" />
                )}
                <span>
                  {cloudStatus.userEmail ? 'Cambiar cuenta nube' : 'Conectar nube Google'}
                </span>
              </button>
            )}
          </div>
          <div
            role="group"
            aria-label="Modo de dispositivo"
            className="inline-flex items-center rounded-xl border border-stone-200 bg-white p-1"
          >
            {(
              [
                ['auto', 'Auto'],
                ['touch', 'Táctil'],
                ['desktop', 'PC'],
              ] as const
            ).map(([mode, label]) => {
              const active = deviceMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setDeviceMode(mode)}
                  className={`touch-compact h-8 rounded-lg px-3 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    active ? 'bg-[#7C2D50] text-white' : 'text-zinc-600 hover:bg-stone-100'
                  }`}
                >
                  {mode === 'touch' ? (
                    <TabletSmartphone className="h-3.5 w-3.5" />
                  ) : mode === 'desktop' ? (
                    <Monitor className="h-3.5 w-3.5" />
                  ) : null}
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {cloudStatus.lastError && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
            <span>{cloudStatus.lastError}</span>
            {cloudStatus.userEmail && !cloudStatus.authorized && (
              <button
                type="button"
                onClick={() => void signOutCloud()}
                className="font-semibold underline text-amber-950"
              >
                Desconectar cuenta
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Brand & Department Selection */}
          <div className="lg:col-span-7 rounded-2xl border border-stone-200 bg-white p-5 sm:p-7">
            <div className="flex items-center gap-4 pb-5 border-b border-stone-200">
              <img
                src="/assets/aistudio/logo_275345d6.jpg"
                alt="Pastelería La Oriental Sin Gluten"
                referrerPolicy="no-referrer"
                className="h-14 w-14 sm:h-16 sm:w-16 rounded-full object-cover border border-stone-200 shrink-0"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-widest text-[#7C2D50]">
                  Pastelería La Oriental · Desde 1950
                </p>
                <h1 className="font-[var(--font-display)] text-2xl sm:text-3xl font-bold text-zinc-900 tracking-tight">
                  APPCC Obrador Ventilla
                </h1>
                <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                  Producción sin gluten, trazabilidad FIFO/FEFO y control sanitario
                </p>
              </div>
            </div>

            <div className="mt-5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-3">
                1 · Selecciona departamento o perfil
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {DEPT_SEEDS.map((d) => {
                  const active = d.id === selectedDept;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setSelectedDept(d.id);
                        setErrorMsg('');
                        if (d.id === 'tiendas') {
                          const tienda = activeInsts.find((i) => i.tipo === 'tienda');
                          if (tienda) setSelectedInst(tienda.id);
                        } else {
                          const obr = activeInsts.find((i) => i.tipo === 'obrador');
                          if (obr) setSelectedInst(obr.id);
                        }
                      }}
                      className={`touch-press text-left rounded-xl border transition-colors ${
                        touchMode ? 'p-4 min-h-[76px]' : 'p-3.5'
                      } ${
                        active
                          ? 'border-[#7C2D50] bg-[#FDF2F6] text-zinc-900'
                          : 'border-stone-200 bg-white hover:border-stone-300 hover:bg-stone-50/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm sm:text-base font-semibold text-zinc-900">{d.label}</span>
                        <span className="text-xs font-mono tabular-nums text-zinc-500">{d.mods.length} mód.</span>
                      </div>
                      <p className="text-xs text-zinc-500 mt-1 line-clamp-2">{d.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-stone-200 space-y-3">
              <div className="flex items-start gap-2.5 rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-3 text-xs text-zinc-600">
                <ShieldCheck className="h-4 w-4 text-[#7C2D50] shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-zinc-900">Acceso confidencial por PIN personal.</span>{' '}
                  Los códigos PIN no se muestran en pantalla ni están disponibles para consulta pública; únicamente el Responsable de Calidad puede visualizarlos o restablecerlos desde <span className="font-medium text-zinc-800">Trabajadores y PIN</span>.
                </div>
              </div>

              {isCloudCalidadAuthorized && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCloudCalidadAccess()}
                  className="touch-press w-full min-h-[48px] rounded-xl border border-[#7C2D50]/30 bg-[#FDF2F6] px-4 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-[#fae6ee] transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#7C2D50]">
                      Sesión Google autorizada de Calidad
                    </div>
                    <div className="text-[11px] text-zinc-600 truncate">
                      {cloudStatus.userEmail} · Acceso directo como Resp. Calidad
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-[#7C2D50] shrink-0" />
                </button>
              )}
            </div>
          </div>

          {/* Facility & Numeric PIN Keypad */}
          <form
            onSubmit={handleLogin}
            className="lg:col-span-5 rounded-2xl border border-stone-200 bg-white p-5 sm:p-7"
          >
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-stone-200">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  2 · Identificación
                </span>
                <h2 className="text-lg font-bold text-zinc-900 mt-0.5">{deptObj.label}</h2>
              </div>
              <Lock className="h-5 w-5 text-[#7C2D50]" />
            </div>

            <div className="mt-4">
              <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 mb-1.5">
                <Building2 className="h-3.5 w-3.5 text-zinc-500" />
                Instalación / sede activa
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activeInsts.map((i) => {
                  const active = selectedInst === i.id;
                  return (
                    <button
                      key={i.id}
                      type="button"
                      onClick={() => setSelectedInst(i.id)}
                      className={`touch-press min-h-[48px] rounded-xl border px-3 py-2 text-left transition-colors ${
                        active
                          ? 'border-[#7C2D50] bg-[#FDF2F6] text-zinc-900'
                          : 'border-stone-200 bg-white text-zinc-700 hover:bg-stone-50'
                      }`}
                    >
                      <div className="text-xs font-semibold truncate">{i.name}</div>
                      <div className="text-[11px] font-mono text-zinc-500">{i.code}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4">
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">PIN personal (4–6 dígitos)</label>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value.replace(/\D/g, ''));
                  setErrorMsg('');
                }}
                placeholder="••••"
                className={`w-full rounded-xl border border-stone-300 bg-stone-50 px-4 text-center font-mono tracking-[0.45em] text-zinc-900 focus:border-[#7C2D50] focus:bg-white focus:outline-none ${
                  touchMode ? 'h-14 text-2xl' : 'h-12 text-xl'
                }`}
              />
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2.5">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => appendDigit(d)}
                  className={`touch-press rounded-xl border border-stone-200 bg-white font-mono font-semibold text-zinc-900 hover:bg-stone-50 active:bg-stone-100 ${
                    touchMode ? 'h-14 sm:h-16 text-xl' : 'h-12 text-base'
                  }`}
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPin('')}
                className={`touch-press rounded-xl border border-stone-200 bg-stone-50 text-xs sm:text-sm font-semibold text-zinc-600 hover:bg-stone-100 ${
                  touchMode ? 'h-14 sm:h-16' : 'h-12'
                }`}
              >
                Limpiar
              </button>
              <button
                type="button"
                onClick={() => appendDigit('0')}
                className={`touch-press rounded-xl border border-stone-200 bg-white font-mono font-semibold text-zinc-900 hover:bg-stone-50 active:bg-stone-100 ${
                  touchMode ? 'h-14 sm:h-16 text-xl' : 'h-12 text-base'
                }`}
              >
                0
              </button>
              <button
                type="button"
                onClick={() => setPin((p) => p.slice(0, -1))}
                className={`touch-press rounded-xl border border-stone-200 bg-stone-50 flex items-center justify-center text-zinc-600 hover:bg-stone-100 ${
                  touchMode ? 'h-14 sm:h-16' : 'h-12'
                }`}
                aria-label="Borrar último dígito"
              >
                <Delete className="h-5 w-5" />
              </button>
            </div>

            {errorMsg && (
              <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={busy || pin.length < 4}
              className={`touch-press mt-5 w-full rounded-xl bg-[#7C2D50] px-4 font-semibold text-white hover:bg-[#642340] disabled:opacity-45 flex items-center justify-center gap-2 transition-colors ${
                touchMode ? 'h-14 text-base' : 'h-12 text-sm'
              }`}
            >
              <span>{busy ? 'Verificando…' : 'Entrar al obrador'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
      </div>
    </div>
  );
};
