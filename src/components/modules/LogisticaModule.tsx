import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  PackageCheck,
  Printer,
  Search,
  ShieldCheck,
  Trash2,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { useAppcc } from '../../context/AppccContext';
import { ALLERGEN_CATALOG } from '../../data/seed';
import {
  checkLotGlutenRelease,
  computeStockSummary,
  makeLote,
  RolePolicy,
  stockBalanceForProduct,
  todayStr,
} from '../../services/domain';
import { compressImageToDataUrl } from '../../services/storage';
import { AppccRecord } from '../../types/appcc';
import { SignOffBlock } from '../ui/SignOffBlock';
import { VerifyQualityModal } from '../ui/VerifyQualityModal';
import { LotLabelData, LotLabelModal } from '../ui/LotLabelModal';

type LogisticaMode = 'recepcion' | 'recepcion_tienda' | 'salidas' | 'pedidos';

export const LogisticaModule: React.FC<{ mode: LogisticaMode }> = ({ mode }) => {
  const { db, session, addRecord, updateRecord, notify } = useAppcc();
  const readOnly = RolePolicy.isReadOnlyForModule(mode, session);
  const canVerify = RolePolicy.canVerifyAppcc(session);

  // Catalog helpers
  const providers = useMemo(
    () =>
      Array.from(
        new Set(
          db.records
            .filter((r) => r.type === 'proveedores')
            .map((r) => String(r.proveedor || r.nombre || '').trim())
            .filter(Boolean),
        ),
      ),
    [db.records],
  );

  const stockItems = useMemo(() => computeStockSummary(db.records), [db.records]);
  const positiveStock = useMemo(() => stockItems.filter((s) => s.balance > 0), [stockItems]);

  const knownMps = useMemo(() => {
    const set = new Set<string>();
    for (const r of db.recetas) {
      for (const i of r.ingredientes) {
        if (i.nombre.toLowerCase() !== 'agua') set.add(i.nombre);
      }
    }
    for (const s of stockItems) {
      if (s.clase === 'mp') set.add(s.producto);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [db.recetas, stockItems]);

  // Recepcion MP state
  const [materia, setMateria] = useState(knownMps[0] || '');
  const [lote, setLote] = useState(() => makeLote('MP'));
  const [kg, setKg] = useState('');
  const [proveedor, setProveedor] = useState(providers[0] || '');
  const [temp, setTemp] = useState('');
  const [caducidad, setCaducidad] = useState('');
  const [albaran, setAlbaran] = useState('');
  const [chkTemp, setChkTemp] = useState<'si' | 'no'>('si');
  const [chkEnvase, setChkEnvase] = useState<'si' | 'no'>('si');
  const [chkLote, setChkLote] = useState<'si' | 'no'>('si');
  const [chkAlergenos, setChkAlergenos] = useState<'si' | 'no'>('si');
  const [recAlergenos, setRecAlergenos] = useState<string[]>([]);
  const [recFotoData, setRecFotoData] = useState<string>('');
  const [fotoBusy, setFotoBusy] = useState(false);

  // Salidas / Pedidos / Recepcion tienda state
  const [prodOut, setProdOut] = useState(positiveStock[0]?.producto || '');
  const [qtyOut, setQtyOut] = useState('');
  const [udOut, setUdOut] = useState('ud');
  const [loteOut, setLoteOut] = useState('');
  const [destino, setDestino] = useState('Tienda Ferraz');
  const [obs, setObs] = useState('');
  const [glutenOverrideOk, setGlutenOverrideOk] = useState(false);
  const [signOperario, setSignOperario] = useState(session?.operario || '');
  const [signPin, setSignPin] = useState('');
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState('');
  const [verifyTarget, setVerifyTarget] = useState<AppccRecord | null>(null);
  const [labelData, setLabelData] = useState<LotLabelData | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<{ src: string; title: string } | null>(null);

  const glutenStatus = useMemo(
    () => (mode === 'salidas' ? checkLotGlutenRelease(db.records, prodOut, loteOut) : null),
    [db.records, loteOut, mode, prodOut],
  );

  const allChecksOk =
    chkTemp === 'si' && chkEnvase === 'si' && chkLote === 'si' && chkAlergenos === 'si';

  const history = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.records
      .filter((r) => r.type === mode)
      .filter((r) =>
        !q
          ? true
          : `${r.materia || ''} ${r.producto || ''} ${r.lote || ''} ${r.proveedor || ''} ${r.destino || ''} ${r.fecha}`
              .toLowerCase()
              .includes(q),
      )
      .slice(0, 60);
  }, [db.records, mode, search]);

  async function handleRecepcionSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    const numKg = Number(kg);
    if (!materia.trim() || !numKg || numKg <= 0) {
      notify('Indica materia prima y cantidad en kg.', 'error');
      return;
    }
    if (!allChecksOk && !obs.trim()) {
      notify('Hay controles no conformes: describe la incidencia en observaciones.', 'error');
      return;
    }

    const failed: string[] = [];
    if (chkTemp === 'no') failed.push('Temperatura');
    if (chkEnvase === 'no') failed.push('Envase íntegro');
    if (chkLote === 'no') failed.push('Lote/caducidad');
    if (chkAlergenos === 'no') failed.push('Garantía sin gluten');

    setSaving(true);
    try {
      const savedLote = lote.trim().toUpperCase();
      await addRecord(
        'recepcion',
        {
          fecha: todayStr(),
          materia: materia.trim(),
          producto: materia.trim(),
          lote: savedLote,
          kg: numKg,
          cantidad: numKg,
          ud: 'kg',
          proveedor: proveedor.trim(),
          temp: temp !== '' ? Number(temp) : null,
          caducidad: caducidad || null,
          albaran: albaran.trim(),
          ok: allChecksOk ? 'Conforme' : 'No conforme',
          checks: {
            temp: chkTemp,
            envase: chkEnvase,
            lote: chkLote,
            alergenos: chkAlergenos,
          },
          checksFailed: failed,
          alergenos: recAlergenos,
          ...(recFotoData ? { fotoData: recFotoData } : {}),
          obs: obs.trim(),
        },
        {
          signOffOperario: signOperario,
          signOffPin: signPin,
        },
      );
      notify(
        allChecksOk
          ? `Recepción conforme: +${numKg} kg de ${materia.trim()}`
          : `Recepción registrada NO CONFORME (NC generada; sin sumar stock)`,
        allChecksOk ? 'ok' : 'warn',
      );
      setKg('');
      setTemp('');
      setAlbaran('');
      setObs('');
      setSignPin('');
      setRecAlergenos([]);
      setRecFotoData('');
      setLote(makeLote(materia.trim()));
      setChkTemp('si');
      setChkEnvase('si');
      setChkLote('si');
      setChkAlergenos('si');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al registrar recepción', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handlePhotoPick(file: File | undefined) {
    if (!file) return;
    setFotoBusy(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setRecFotoData(dataUrl);
      notify('Fotografía comprimida y adjuntada.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'No se pudo procesar la foto', 'error');
    } finally {
      setFotoBusy(false);
    }
  }

  async function handleLogisticaSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    const qty = Number(qtyOut);
    if (!prodOut.trim() || !qty || qty <= 0) {
      notify('Indica producto y cantidad válida.', 'error');
      return;
    }

    if (mode === 'salidas') {
      const bal = stockBalanceForProduct(db.records, prodOut.trim());
      if (bal < qty) {
        notify(`Stock insuficiente de «${prodOut.trim()}» (disponible: ${bal.toFixed(2)}).`, 'error');
        return;
      }
      if (glutenStatus?.status === 'failed') {
        notify(glutenStatus.reason, 'error');
        return;
      }
      if (glutenStatus?.status === 'missing' && !glutenOverrideOk) {
        notify('Marca la confirmación de liberación o registra antes el control sin gluten del lote.', 'warn');
        return;
      }
    }

    setSaving(true);
    try {
      await addRecord(
        mode,
        {
          fecha: todayStr(),
          producto: prodOut.trim(),
          cantidad: qty,
          ud: udOut,
          lote: loteOut.trim().toUpperCase(),
          destino: destino.trim(),
          estado: mode === 'pedidos' ? 'Pendiente' : 'Enviado',
          ...(mode === 'salidas' && glutenStatus
            ? { glutenReleaseStatus: glutenStatus.status, glutenCheckId: glutenStatus.matchingCheck?.id || null }
            : {}),
          obs: obs.trim(),
        },
        mode !== 'pedidos'
          ? {
              signOffOperario: signOperario,
              signOffPin: signPin,
            }
          : undefined,
      );
      notify(
        mode === 'salidas'
          ? `Salida registrada: −${qty} ${udOut} hacia ${destino}`
          : mode === 'pedidos'
            ? `Pedido creado para ${destino}`
            : `Recepción en tienda guardada`,
      );
      setQtyOut('');
      setLoteOut('');
      setObs('');
      setGlutenOverrideOk(false);
      setSignPin('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al guardar registro', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {!readOnly && mode === 'recepcion' && (
        <form onSubmit={handleRecepcionSubmit} className="rounded-xl border border-stone-200 bg-white p-5 space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-stone-200">
            <div>
              <h3 className="text-base font-bold text-zinc-900">Recepción de materias primas</h3>
              <p className="text-xs text-zinc-500">
                Verifica los 4 controles obligatorios de entrada. Las recepciones conformes alimentan stock y FEFO.
              </p>
            </div>
            <PackageCheck className="h-5 w-5 text-[#7C2D50]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Materia prima *</label>
              <input
                type="text"
                list="mp-known-list"
                required
                value={materia}
                onChange={(e) => {
                  setMateria(e.target.value);
                  setLote(makeLote(e.target.value));
                }}
                placeholder="Ej. Harina de arroz"
                className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
              />
              <datalist id="mp-known-list">
                {knownMps.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Lote proveedor / interno *</label>
              <input
                type="text"
                required
                value={lote}
                onChange={(e) => setLote(e.target.value)}
                className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm font-mono uppercase focus:border-[#7C2D50] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Cantidad (kg) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={kg}
                onChange={(e) => setKg(e.target.value)}
                className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm font-mono tabular-nums focus:border-[#7C2D50] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Proveedor</label>
              <input
                type="text"
                list="providers-list"
                value={proveedor}
                onChange={(e) => setProveedor(e.target.value)}
                placeholder="Proveedor homologado"
                className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
              />
              <datalist id="providers-list">
                {providers.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Temp. vehículo/producto (°C)</label>
              <input
                type="number"
                step="0.1"
                value={temp}
                onChange={(e) => setTemp(e.target.value)}
                placeholder="Ej. 3.5"
                className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm font-mono tabular-nums focus:border-[#7C2D50] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Fecha caducidad</label>
              <input
                type="date"
                value={caducidad}
                onChange={(e) => setCaducidad(e.target.value)}
                className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm font-mono tabular-nums focus:border-[#7C2D50] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Nº Albarán</label>
              <input
                type="text"
                value={albaran}
                onChange={(e) => setAlbaran(e.target.value)}
                placeholder="Ej. ALB-4450"
                className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm font-mono uppercase focus:border-[#7C2D50] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Dictamen</label>
              <div
                className={`h-11 rounded-lg border px-3 flex items-center justify-center gap-1.5 text-sm font-semibold ${
                  allChecksOk
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
                }`}
              >
                {allChecksOk ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
                {allChecksOk ? 'Conforme' : 'No conforme'}
              </div>
            </div>
          </div>

          {/* 4 mandatory reception checks */}
          <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-600 mb-3">
              4 Controles obligatorios en muelle
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {(
                [
                  ['Temperatura adecuada', chkTemp, setChkTemp],
                  ['Envases íntegros / limpios', chkEnvase, setChkEnvase],
                  ['Lote y caducidad legibles', chkLote, setChkLote],
                  ['Garantía sin gluten', chkAlergenos, setChkAlergenos],
                ] as const
              ).map(([label, val, setter]) => (
                <div key={label} className="rounded-lg border border-stone-200 bg-white p-3">
                  <div className="text-xs font-medium text-zinc-800 mb-2">{label}</div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setter('si')}
                      className={`touch-press h-11 rounded-xl text-xs font-semibold border ${
                        val === 'si'
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-white border-stone-200 text-zinc-600'
                      }`}
                    >
                      Sí
                    </button>
                    <button
                      type="button"
                      onClick={() => setter('no')}
                      className={`touch-press h-11 rounded-xl text-xs font-semibold border ${
                        val === 'no'
                          ? 'bg-rose-600 border-rose-600 text-white'
                          : 'bg-white border-stone-200 text-zinc-600'
                      }`}
                    >
                      No
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Allergen declaration + photo evidence */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 rounded-xl border border-stone-200 bg-white p-3.5 space-y-2">
              <div className="text-xs font-semibold text-zinc-700">
                Alérgenos declarados en ficha MP (exento de gluten)
              </div>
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

            <div className="lg:col-span-5 rounded-xl border border-stone-200 bg-white p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-700">
                  Foto albarán / estado mercancía {!allChecksOk && '(recomendada en rechazo)'}
                </span>
                {recFotoData && (
                  <button
                    type="button"
                    onClick={() => setRecFotoData('')}
                    className="inline-flex items-center gap-1 text-xs text-rose-700 hover:underline"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Quitar
                  </button>
                )}
              </div>
              <div className="flex items-center gap-3">
                <label className="touch-press inline-flex items-center gap-2 rounded-lg border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-stone-100 cursor-pointer">
                  <Camera className="h-4 w-4 text-[#7C2D50]" />
                  <span>{fotoBusy ? 'Comprimiendo…' : recFotoData ? 'Cambiar foto' : 'Capturar / subir foto'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      void handlePhotoPick(f);
                    }}
                  />
                </label>
                {recFotoData && (
                  <button
                    type="button"
                    onClick={() => setPreviewPhoto({ src: recFotoData, title: `Recepción ${materia || 'MP'}` })}
                    className="h-12 w-16 overflow-hidden rounded-lg border border-stone-300 shrink-0"
                  >
                    <img src={recFotoData} alt="Vista previa recepción" className="h-full w-full object-cover" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Observaciones {!allChecksOk && <span className="text-rose-600">* (obligatorio)</span>}
            </label>
            <textarea
              rows={2}
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              placeholder="Incidencias de transporte, rechazo parcial o ubicación"
              className="w-full rounded-xl border border-stone-300 p-3 text-sm focus:border-[#7C2D50] focus:outline-none"
            />
          </div>

          <SignOffBlock
            operario={signOperario}
            onOperarioChange={setSignOperario}
            pin={signPin}
            onPinChange={setSignPin}
          />

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="h-11 rounded-xl bg-[#7C2D50] px-6 text-sm font-semibold text-white hover:bg-[#642340] disabled:opacity-50"
            >
              {saving ? 'Guardando…' : 'Registrar recepción MP'}
            </button>
          </div>
        </form>
      )}

      {!readOnly && mode !== 'recepcion' && (
        <form onSubmit={handleLogisticaSubmit} className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-stone-200">
            <div>
              <h3 className="text-base font-bold text-zinc-900">
                {mode === 'salidas'
                  ? 'Salida / expedición desde obrador'
                  : mode === 'pedidos'
                    ? 'Nuevo pedido logística a tienda'
                    : 'Recepción en tienda desde obrador'}
              </h3>
              <p className="text-xs text-zinc-500">
                {mode === 'salidas'
                  ? 'Comprueba saldo disponible y descuenta automáticamente del stock.'
                  : mode === 'pedidos'
                    ? 'Planificación de mercancía disponible para reparto.'
                    : 'Confirmación de llegada y estado de mercancía en tienda.'}
              </p>
            </div>
            {mode === 'salidas' ? (
              <Truck className="h-5 w-5 text-[#7C2D50]" />
            ) : (
              <ClipboardCheck className="h-5 w-5 text-[#7C2D50]" />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Producto</label>
              <select
                value={prodOut}
                onChange={(e) => setProdOut(e.target.value)}
                required
                className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
              >
                <option value="">— Seleccionar —</option>
                {(mode === 'salidas' || mode === 'pedidos' ? positiveStock : stockItems).map((s) => (
                  <option key={s.producto} value={s.producto}>
                    {s.producto} (disp: {s.balance.toFixed(1)} {s.ud})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Cantidad</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                required
                value={qtyOut}
                onChange={(e) => setQtyOut(e.target.value)}
                className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm font-mono tabular-nums focus:border-[#7C2D50] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Unidad</label>
              <select
                value={udOut}
                onChange={(e) => setUdOut(e.target.value)}
                className="w-full h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
              >
                <option value="ud">ud</option>
                <option value="kg">kg</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 mb-1">Lote</label>
              <input
                type="text"
                value={loteOut}
                onChange={(e) => setLoteOut(e.target.value)}
                placeholder="Lote"
                className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm font-mono uppercase focus:border-[#7C2D50] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                {mode === 'recepcion_tienda' ? 'Origen' : 'Destino'}
              </label>
              <input
                type="text"
                value={destino}
                onChange={(e) => setDestino(e.target.value)}
                className="w-full h-11 rounded-lg border border-stone-300 px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <input
              type="text"
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              placeholder="Observaciones de reparto / albarán interno"
              className="w-full h-10 rounded-lg border border-stone-300 px-3 text-sm focus:border-[#7C2D50] focus:outline-none"
            />
          </div>

          {mode === 'salidas' && glutenStatus && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs space-y-2 ${
                glutenStatus.status === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : glutenStatus.status === 'failed'
                    ? 'border-rose-300 bg-rose-50 text-rose-900'
                    : 'border-amber-200 bg-amber-50 text-amber-950'
              }`}
            >
              <div className="flex items-start gap-2 font-semibold">
                {glutenStatus.status === 'ok' ? (
                  <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                ) : glutenStatus.status === 'failed' ? (
                  <XCircle className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                )}
                <span>{glutenStatus.reason}</span>
              </div>
              {glutenStatus.status === 'missing' && (
                <label className="flex items-center gap-2 text-xs font-medium text-amber-950 cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={glutenOverrideOk}
                    onChange={(e) => setGlutenOverrideOk(e.target.checked)}
                    className="accent-[#7C2D50] h-4 w-4"
                  />
                  <span>
                    Confirmar expedición verificada manualmente ({canVerify ? 'Calidad' : 'bajo supervisión Calidad'})
                  </span>
                </label>
              )}
            </div>
          )}

          {mode !== 'pedidos' && (
            <SignOffBlock
              operario={signOperario}
              onOperarioChange={setSignOperario}
              pin={signPin}
              onPinChange={setSignPin}
            />
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving || (mode === 'salidas' && glutenStatus?.status === 'failed')}
              className="h-11 rounded-xl bg-[#7C2D50] px-6 text-sm font-semibold text-white hover:bg-[#642340] disabled:opacity-50"
            >
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </form>
      )}

      {/* History */}
      <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h4 className="text-sm font-semibold text-zinc-900">Historial registrado</h4>
          <div className="relative w-full sm:w-64">
            <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-2.5" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar producto, lote, proveedor…"
              className="w-full h-9 rounded-lg border border-stone-200 pl-9 pr-3 text-xs focus:border-[#7C2D50] focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-stone-50 text-xs font-semibold text-zinc-500 border-b border-stone-200">
              <tr>
                <th className="px-4 py-2.5">Fecha</th>
                <th className="px-4 py-2.5">Producto / MP</th>
                <th className="px-4 py-2.5">Lote</th>
                <th className="px-4 py-2.5 text-right">Cantidad</th>
                <th className="px-4 py-2.5">{mode === 'recepcion' ? 'Proveedor' : 'Destino / Estado'}</th>
                <th className="px-4 py-2.5">Dictamen / Firmas</th>
                <th className="px-4 py-2.5 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-zinc-500">
                    Sin registros todavía.
                  </td>
                </tr>
              ) : (
                history.map((r) => {
                  const recAlergs = Array.isArray(r.alergenos) ? (r.alergenos as string[]) : [];
                  const fotoSrc = typeof r.fotoData === 'string' && r.fotoData ? r.fotoData : '';
                  return (
                    <tr key={r.id} className="hover:bg-stone-50/70">
                      <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-zinc-600">{r.fecha}</td>
                      <td className="px-4 py-2.5 font-medium text-zinc-900">
                        <div className="flex items-center gap-2">
                          {fotoSrc && (
                            <button
                              type="button"
                              onClick={() => setPreviewPhoto({ src: fotoSrc, title: `${String(r.materia || r.producto || 'MP')} · ${r.lote || r.fecha}` })}
                              className="h-9 w-9 rounded-lg overflow-hidden border border-stone-300 shrink-0"
                              title="Ver fotografía adjunta"
                            >
                              <img src={fotoSrc} alt="Evidencia" className="h-full w-full object-cover" />
                            </button>
                          )}
                          <div>
                            <div>{String(r.materia || r.producto || '—')}</div>
                            {recAlergs.length > 0 && (
                              <div className="text-[11px] font-normal text-zinc-500">Alérg.: {recAlergs.join(', ')}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-zinc-700">{String(r.lote || '—')}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-zinc-900">
                        {String(r.cantidad ?? r.kg ?? '—')} {String(r.ud || 'kg')}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-zinc-600">
                        {mode === 'recepcion'
                          ? String(r.proveedor || '—')
                          : `${String(r.destino || '—')} · ${String(r.estado || '')}`}
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        {Boolean(r.ok) && (
                          <div className={r.ok === 'No conforme' ? 'font-semibold text-rose-700' : 'font-semibold text-emerald-700'}>
                            {String(r.ok)}
                          </div>
                        )}
                        <div className="text-zinc-500">Op: {r.firmadoPor || r.registradoPor}</div>
                        {(r.verified || r.firmaCalidadOk) && (
                          <div className="text-emerald-700 font-medium">
                            Cal: {r.firmaCalidadPor || r.verifiedBy}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          {mode === 'recepcion' && (
                            <button
                              type="button"
                              onClick={() =>
                                setLabelData({
                                  titulo: 'Etiqueta recepción materia prima',
                                  producto: String(r.materia || r.producto || 'Materia prima'),
                                  lote: String(r.lote || '—'),
                                  fechaElaboracion: r.fecha,
                                  fechaCaducidad: r.caducidad ? String(r.caducidad) : undefined,
                                  cantidad: `${String(r.kg ?? r.cantidad ?? '—')} kg`,
                                  instalacion: r.instalacionName,
                                  operario: r.firmadoPor || r.registradoPor,
                                  alergenos: recAlergs,
                                  notas: r.proveedor ? `Proveedor: ${String(r.proveedor)}` : undefined,
                                  tipo: 'mp',
                                })
                              }
                              className="touch-compact inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-zinc-700 hover:bg-stone-50"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              <span>Etiqueta</span>
                            </button>
                          )}
                          {mode === 'pedidos' && r.estado !== 'Completado' && !readOnly && (
                            <button
                              type="button"
                              onClick={() => updateRecord(r.id, { estado: 'Completado' })}
                              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                            >
                              Completar
                            </button>
                          )}
                          {canVerify && mode !== 'pedidos' && !(r.verified || r.firmaCalidadOk) && (
                            <button
                              type="button"
                              onClick={() => setVerifyTarget(r)}
                              className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#7C2D50] hover:bg-[#FDF2F6]"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" /> Firmar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <VerifyQualityModal record={verifyTarget} onClose={() => setVerifyTarget(null)} />
      <LotLabelModal label={labelData} onClose={() => setLabelData(null)} />
      {previewPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 p-4"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="max-w-xl w-full rounded-2xl bg-white p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-zinc-900">{previewPhoto.title}</span>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="rounded-lg p-1.5 text-zinc-500 hover:bg-stone-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img src={previewPhoto.src} alt={previewPhoto.title} className="w-full max-h-[70vh] object-contain rounded-xl border border-stone-200" />
          </div>
        </div>
      )}
    </div>
  );
};
