'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  MessageCircle,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import {
  formatCurrency,
  formatDeliveryDate,
  formatLbsLabel,
} from '@/lib/format';
import {
  OBSERVED_FIELD_LABELS,
  type EditableOrderField,
} from '@/lib/order-state-machine';
import {
  getSupabaseBrowserClient,
  ORDER_REFERENCES_BUCKET,
} from '@/lib/supabase/client';
import { buildWhatsAppUrl } from '@/lib/whatsapp';
import {
  COVERAGE_LABELS,
  MOISTURE_LABELS,
  ORDER_STATUS_LABELS,
  PRODUCTION_STATUSES,
  type Bakery,
  type CoverageType,
  type CustomOrder,
  type OrderAuditLog,
  type OrderStatus,
} from '@/types/database';

interface TrackingPayload {
  order: CustomOrder;
  bakery: Bakery | null;
  auditLogs: OrderAuditLog[];
  observedEditableFields: EditableOrderField[];
  source: 'supabase' | 'demo';
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

function getProgressStepIndex(status: OrderStatus): number {
  switch (status) {
    case 'BORRADOR':
    case 'REVISION_ENCARGADO':
    case 'OBSERVADO_CLIENTE':
    case 'ESCALADO_MANUAL':
      return 0;
    case 'ESPERANDO_ANTICIPO':
      return 1;
    case 'VALIDANDO_PAGO':
      return 2;
    case 'CONFIRMADO_AGENDA':
      return 3;
    case 'EN_HORNO':
    case 'DECORANDO':
    case 'LISTO_PARA_ENTREGA':
      return 4;
    case 'ENTREGADO':
      return 5;
    default:
      return 0;
  }
}

const STEPS = [
  'Revisión',
  'Anticipo',
  'Validación',
  'Confirmado',
  'En taller',
  'Entregado',
] as const;

export function OrderTrackingClient({ orderCode }: { orderCode: string }) {
  const [data, setData] = useState<TrackingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Estado para subida de comprobante
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);

  // Estado para corrección parcial en OBSERVADO_CLIENTE
  const [editCoverage, setEditCoverage] = useState<CoverageType>('cream');
  const [editLbs, setEditLbs] = useState<number>(2);
  const [editPortions, setEditPortions] = useState<number>(20);
  const [editDelivery, setEditDelivery] = useState<string>('');
  const [editDedication, setEditDedication] = useState<string>('');
  const [editAllergies, setEditAllergies] = useState<string>('');
  const [editAck, setEditAck] = useState<boolean>(false);
  const [editSuspected, setEditSuspected] = useState<boolean>(false);
  const [editComment, setEditComment] = useState<string>('');
  const [savingCorrection, setSavingCorrection] = useState(false);

  async function loadOrder() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/orders/${encodeURIComponent(orderCode)}`,
        { cache: 'no-store' }
      );
      const json = (await res.json()) as TrackingPayload & { error?: string };
      if (!res.ok) {
        setError(json.error || 'No se encontró el pedido.');
        setData(null);
        return;
      }
      setData(json);
      const o = json.order;
      setEditCoverage(o.coverage_type);
      setEditLbs(Number(o.lbs));
      setEditPortions(Number(o.requested_portions));
      const dt = new Date(o.delivery_datetime);
      if (!Number.isNaN(dt.getTime())) {
        const pad = (n: number) => String(n).padStart(2, '0');
        setEditDelivery(
          `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`
        );
      }
      setEditDedication(o.dedication_text ?? '');
      setEditAllergies(o.allergies ?? '');
      setEditAck(Boolean(o.mismatch_acknowledged));
      setEditSuspected(Boolean(o.suspected_fondant_image));
    } catch {
      setError('Error de conexión cargando tu pedido.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOrder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderCode]);

  async function handleReceiptFileChange(
    event: React.ChangeEvent<HTMLInputElement>
  ) {
    setError(null);
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Sube una imagen válida del comprobante (JPG, PNG o WebP).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('El comprobante supera el máximo de 5 MB.');
      return;
    }
    setReceiptFile(file);
    const dataUrl = await fileToDataUrl(file);
    setReceiptPreview(dataUrl);
  }

  async function handleUploadReceipt(event: React.FormEvent) {
    event.preventDefault();
    if (!data || !receiptFile || !receiptPreview) {
      setError('Selecciona primero la imagen del comprobante.');
      return;
    }
    setUploadingReceipt(true);
    setError(null);
    setFeedback(null);
    try {
      let receiptUrl = receiptPreview;
      const supabase = getSupabaseBrowserClient();
      if (supabase && data.source === 'supabase' && data.bakery) {
        const ext = receiptFile.name.split('.').pop() || 'jpg';
        const filePath = `${data.bakery.id}/receipts/${data.order.order_code}-${Date.now()}.${ext}`;
        const { error: uploadErr } = await supabase.storage
          .from(ORDER_REFERENCES_BUCKET)
          .upload(filePath, receiptFile, { upsert: true });
        if (!uploadErr) {
          const { data: pub } = supabase.storage
            .from(ORDER_REFERENCES_BUCKET)
            .getPublicUrl(filePath);
          receiptUrl = pub.publicUrl;
        }
      }

      const res = await fetch(
        `/api/orders/${encodeURIComponent(data.order.order_code)}/receipt`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            payment_receipt_url: receiptUrl,
            reported_amount: data.order.deposit_required,
          }),
        }
      );
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error || 'No se pudo enviar el comprobante.');
        return;
      }
      setReceiptFile(null);
      setReceiptPreview(null);
      setFeedback(
        'Comprobante recibido. El encargado lo validará para confirmar tu cupo en agenda.'
      );
      await loadOrder();
    } catch {
      setError('Error subiendo el comprobante.');
    } finally {
      setUploadingReceipt(false);
    }
  }

  async function handleSubmitCorrection(event: React.FormEvent) {
    event.preventDefault();
    if (!data) return;
    setSavingCorrection(true);
    setError(null);
    setFeedback(null);
    try {
      const fields = new Set(data.observedEditableFields);
      const payload: Record<string, unknown> = {
        customer_comment: editComment,
      };
      if (fields.has('coverage_type')) payload.coverage_type = editCoverage;
      if (fields.has('lbs')) payload.lbs = editLbs;
      if (fields.has('requested_portions'))
        payload.requested_portions = editPortions;
      if (fields.has('delivery_datetime') && editDelivery)
        payload.delivery_datetime = new Date(editDelivery).toISOString();
      if (fields.has('dedication_text')) payload.dedication_text = editDedication;
      if (fields.has('allergies')) payload.allergies = editAllergies;
      if (fields.has('reference_image')) {
        payload.mismatch_acknowledged = editAck;
        payload.suspected_fondant_image = editSuspected;
      }

      const res = await fetch(
        `/api/orders/${encodeURIComponent(data.order.order_code)}/correction`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error || 'No se pudo guardar tu corrección.');
        return;
      }
      setEditComment('');
      setFeedback(
        '¡Listo! Guardamos únicamente los campos observados y devolvimos tu pedido a revisión del encargado.'
      );
      await loadOrder();
    } catch {
      setError('Error enviando la corrección.');
    } finally {
      setSavingCorrection(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto flex min-h-screen max-w-2xl items-center justify-center px-4">
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin text-amber-700" />
          Consultando pedido #{orderCode}...
        </div>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center px-4 py-12">
        <div className="rounded-xl border border-slate-300 bg-white p-8 text-center shadow-sm">
          <AlertTriangle className="mx-auto h-10 w-10 text-amber-700" />
          <h1 className="mt-3 text-xl font-bold text-slate-900">
            Pedido #{orderCode} no encontrado
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {error || 'Verifica que el código o enlace esté escrito correctamente.'}
          </p>
          <Link
            href="/dulce-horno"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-amber-700 px-5 py-3 text-sm font-semibold text-white hover:bg-amber-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Volver al cotizador
          </Link>
        </div>
      </main>
    );
  }

  const { order, bakery, auditLogs, observedEditableFields, source } = data;
  const currency = bakery?.currency ?? 'COP';
  const locale = bakery?.locale ?? 'es-CO';
  const remainingBalance = Math.max(
    0,
    order.calculated_total - order.deposit_paid_amount
  );
  const progressIdx = getProgressStepIndex(order.status);
  const isObserved = order.status === 'OBSERVADO_CLIENTE';
  const canUploadReceipt =
    order.status === 'ESPERANDO_ANTICIPO' || order.status === 'VALIDANDO_PAGO';
  const isConfirmedOrProd =
    PRODUCTION_STATUSES.includes(order.status) || order.status === 'ENTREGADO';

  const whatsappContactUrl = bakery
    ? buildWhatsAppUrl(
        bakery.whatsapp_phone,
        `Hola ${bakery.name}, tengo una consulta sobre mi pedido #${order.order_code} (${ORDER_STATUS_LABELS[order.status]}).`
      )
    : null;

  return (
    <div className="min-h-screen pb-16">
      {/* Header oscuro unificado */}
      <header className="border-b border-slate-800 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3.5">
          <div className="min-w-0">
            <Link
              href={bakery ? `/${bakery.slug}` : '/'}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 transition hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {bakery?.name ?? 'Pastelería'}
            </Link>
            <h1 className="mt-0.5 text-lg font-bold tracking-tight text-white">
              Seguimiento #{order.order_code}
            </h1>
          </div>
          <div className="flex flex-col items-end gap-1">
            <span
              className={`rounded-md px-2.5 py-1 text-[11px] font-bold ${
                isObserved
                  ? 'bg-amber-500 text-slate-950'
                  : isConfirmedOrProd
                    ? 'bg-emerald-600 text-white'
                    : order.status === 'VALIDANDO_PAGO'
                      ? 'bg-slate-700 text-white'
                      : 'bg-slate-800 text-amber-300 ring-1 ring-slate-700'
              }`}
            >
              {ORDER_STATUS_LABELS[order.status]}
            </span>
            <span className="text-[11px] text-slate-400">
              v{order.version} {source === 'demo' ? '· Demo local' : ''}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-5 px-4 pt-5">
        {feedback && (
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-950">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
            <span>{feedback}</span>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-900">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
            <span>{error}</span>
          </div>
        )}

        {/* Línea de progreso */}
        {order.status !== 'CANCELADO' && order.status !== 'ARCHIVADO_SIN_CUPO' && (
          <section className="rounded-xl border border-slate-300 bg-white p-4 shadow-sm sm:p-5">
            <div className="grid grid-cols-6 gap-1 text-center">
              {STEPS.map((label, idx) => {
                const done = idx < progressIdx;
                const active = idx === progressIdx;
                return (
                  <div key={label} className="flex flex-col items-center gap-1">
                    <div
                      className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold ${
                        done
                          ? 'bg-emerald-600 text-white'
                          : active
                            ? 'bg-slate-900 text-white ring-4 ring-slate-200'
                            : 'bg-slate-100 text-slate-400'
                      }`}
                    >
                      {done ? '✓' : idx + 1}
                    </div>
                    <span
                      className={`text-[10px] font-semibold leading-tight sm:text-[11px] ${
                        active
                          ? 'text-slate-900'
                          : done
                            ? 'text-emerald-700'
                            : 'text-slate-400'
                      }`}
                    >
                      {label}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* ================================================================
            OBSERVADO_CLIENTE: Edición PARCIAL sin repetir el formulario
           ================================================================ */}
        {isObserved && (
          <section className="rounded-xl border-2 border-amber-500 bg-amber-50 p-5 shadow-sm sm:p-6">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-amber-700" />
              <div>
                <h2 className="text-base font-bold text-amber-950">
                  Necesitamos un ajuste rápido antes de agendar
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-amber-900">
                  <strong>Motivo del encargado:</strong>{' '}
                  {order.observation_reason ||
                    'Revisa y confirma los campos marcados abajo.'}
                </p>
                <p className="mt-2 text-xs text-amber-800">
                  Solo editas estos campos — el resto de tu pedido se mantiene intacto:
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {observedEditableFields.map((field) => (
                    <span
                      key={field}
                      className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-400"
                    >
                      {OBSERVED_FIELD_LABELS[field]}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <form
              onSubmit={handleSubmitCorrection}
              className="mt-5 space-y-4 rounded-xl border border-amber-300 bg-white p-4"
            >
              {observedEditableFields.includes('coverage_type') && (
                <div>
                  <label className="block text-xs font-bold text-slate-900">
                    Tipo de cobertura
                  </label>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    {(['cream', 'fondant', 'semi_naked'] as CoverageType[]).map(
                      (cov) => (
                        <button
                          key={cov}
                          type="button"
                          onClick={() => {
                            setEditCoverage(cov);
                            if (cov !== 'cream') setEditAck(true);
                          }}
                          className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                            editCoverage === cov
                              ? 'border-amber-700 bg-amber-50 text-amber-900 ring-2 ring-amber-200'
                              : 'border-slate-300 bg-white text-slate-600 hover:border-amber-400'
                          }`}
                        >
                          {COVERAGE_LABELS[cov]}
                        </button>
                      )
                    )}
                  </div>
                </div>
              )}

              {observedEditableFields.includes('reference_image') &&
                editCoverage === 'cream' && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5">
                    <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-900">
                      <input
                        type="checkbox"
                        checked={editAck}
                        onChange={(e) => setEditAck(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-amber-500 text-amber-700"
                      />
                      <span className="font-semibold leading-snug">
                        Entiendo que la foto es de referencia y el acabado final
                        corresponde al material seleccionado (crema).
                      </span>
                    </label>
                  </div>
                )}

              {observedEditableFields.includes('lbs') && (
                <div>
                  <label
                    htmlFor="edit-lbs"
                    className="block text-xs font-bold text-slate-900"
                  >
                    Peso en libras (lb)
                  </label>
                  <input
                    id="edit-lbs"
                    type="number"
                    step="0.5"
                    min="0.5"
                    value={editLbs}
                    onChange={(e) =>
                      setEditLbs(Math.max(0.5, Number(e.target.value) || 0.5))
                    }
                    className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm font-semibold"
                  />
                </div>
              )}

              {observedEditableFields.includes('requested_portions') && (
                <div>
                  <label
                    htmlFor="edit-portions"
                    className="block text-xs font-bold text-slate-900"
                  >
                    Número de porciones
                  </label>
                  <input
                    id="edit-portions"
                    type="number"
                    min="1"
                    value={editPortions}
                    onChange={(e) =>
                      setEditPortions(Math.max(1, Math.floor(Number(e.target.value) || 1)))
                    }
                    className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm font-semibold"
                  />
                </div>
              )}

              {observedEditableFields.includes('delivery_datetime') && (
                <div>
                  <label
                    htmlFor="edit-delivery"
                    className="block text-xs font-bold text-slate-900"
                  >
                    Nueva fecha y hora de entrega
                  </label>
                  <input
                    id="edit-delivery"
                    type="datetime-local"
                    value={editDelivery}
                    onChange={(e) => setEditDelivery(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
              )}

              {observedEditableFields.includes('dedication_text') && (
                <div>
                  <label
                    htmlFor="edit-dedication"
                    className="block text-xs font-bold text-slate-900"
                  >
                    Texto de dedicatoria
                  </label>
                  <input
                    id="edit-dedication"
                    type="text"
                    maxLength={60}
                    value={editDedication}
                    onChange={(e) => setEditDedication(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
              )}

              {observedEditableFields.includes('allergies') && (
                <div>
                  <label
                    htmlFor="edit-allergies"
                    className="block text-xs font-bold text-red-800"
                  >
                    Alergias o restricciones
                  </label>
                  <input
                    id="edit-allergies"
                    type="text"
                    value={editAllergies}
                    onChange={(e) => setEditAllergies(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-red-200 px-3 text-sm"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="edit-comment"
                  className="block text-xs font-semibold text-slate-600"
                >
                  Nota opcional para el encargado
                </label>
                <input
                  id="edit-comment"
                  type="text"
                  placeholder="Ej: Perfecto, prefiero pastillaje para que quede igual a la foto."
                  value={editComment}
                  onChange={(e) => setEditComment(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={savingCorrection}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-amber-700 disabled:opacity-60"
              >
                {savingCorrection ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Guardar ajuste y enviar a revisión
              </button>
            </form>
          </section>
        )}

        {/* ================================================================
            ESPERANDO_ANTICIPO / VALIDANDO_PAGO: Subida de comprobante
           ================================================================ */}
        {canUploadReceipt && (
          <section className="rounded-xl border border-slate-300 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {order.status === 'VALIDANDO_PAGO'
                    ? 'Comprobante en validación'
                    : 'Sube tu comprobante de anticipo'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  El cupo diario solo se reserva cuando el encargado aprueba el anticipo.
                </p>
              </div>
              <span className="rounded-xl bg-amber-100 px-3 py-1.5 text-sm font-bold text-amber-900">
                {formatCurrency(order.deposit_required, currency, locale)}
              </span>
            </div>

            {order.payment_receipt_url && (
              <div className="mt-4 overflow-hidden rounded-xl border border-slate-300 bg-slate-50 p-3">
                <p className="mb-2 text-xs font-semibold text-slate-600">
                  Comprobante actual cargado:
                </p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={order.payment_receipt_url}
                  alt="Comprobante de anticipo"
                  className="mx-auto max-h-64 rounded-xl object-contain"
                />
              </div>
            )}

            <form onSubmit={handleUploadReceipt} className="mt-4 space-y-3">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center transition hover:border-amber-600">
                <Upload className="h-6 w-6 text-amber-700" />
                <span className="mt-1.5 text-sm font-semibold text-slate-900">
                  {receiptFile
                    ? `Archivo listo: ${receiptFile.name}`
                    : order.status === 'VALIDANDO_PAGO'
                      ? 'Reemplazar comprobante (opcional)'
                      : 'Toca para subir captura de transferencia'}
                </span>
                <span className="text-[11px] text-slate-600">
                  JPG, PNG o WebP · Máx. 5 MB
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleReceiptFileChange}
                  className="hidden"
                />
              </label>

              {receiptPreview && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={receiptPreview}
                  alt="Vista previa comprobante"
                  className="mx-auto max-h-52 rounded-xl border border-slate-300 object-contain"
                />
              )}

              <button
                type="submit"
                disabled={!receiptFile || uploadingReceipt}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-700 px-5 py-3 text-sm font-bold text-white transition hover:bg-amber-700 disabled:opacity-50"
              >
                {uploadingReceipt ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                Enviar comprobante para validación
              </button>
            </form>
          </section>
        )}

        {/* Resumen inmutable del pedido */}
        <section className="rounded-xl border border-slate-300 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-base font-bold text-slate-900">
            Resumen del pedido
          </h2>
          <p className="text-xs text-slate-600">
            Precios finales (impuestos incluidos) · Snapshot v{order.version}
          </p>

          <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[11px] font-semibold uppercase text-slate-600">
                Cobertura y tamaño
              </p>
              <p className="mt-0.5 font-bold text-slate-900">
                {COVERAGE_LABELS[order.coverage_type]} · {formatLbsLabel(order.lbs)} ({order.requested_portions} porc.)
              </p>
              {Array.isArray(order.tiers_snapshot) && order.tiers_snapshot.length >= 2 && (
                <p className="mt-0.5 text-xs font-semibold text-amber-900">
                  {order.tiers_snapshot
                    .map((t) => `Piso ${t.tier}: ${formatLbsLabel(t.lbs)}`)
                    .join(' · ')}
                </p>
              )}
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[11px] font-semibold uppercase text-slate-600">
                Entrega
              </p>
              <p className="mt-0.5 font-bold text-slate-900">
                {formatDeliveryDate(order.delivery_datetime, locale)}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[11px] font-semibold uppercase text-slate-600">
                Sabor, relleno y humedad
              </p>
              <p className="mt-0.5 font-medium text-slate-900">
                {order.cake_flavor} / {order.filling_flavor}
              </p>
              <p className="text-xs text-slate-600">
                {MOISTURE_LABELS[order.moisture_level ?? 'dry']}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[11px] font-semibold uppercase text-slate-600">
                Dedicatoria
              </p>
              <p className="mt-0.5 font-medium text-slate-900">
                {order.dedication_text || 'Sin dedicatoria'}
              </p>
            </div>
          </div>

          {order.allergies && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-sm font-bold text-red-800">
              <ShieldAlert className="h-5 w-5 shrink-0" />
              Alergias: {order.allergies}
            </div>
          )}

          {order.reference_image_url && (
            <div className="mt-4 overflow-hidden rounded-xl border border-slate-300 bg-slate-50 p-3">
              <p className="mb-2 text-xs font-semibold text-slate-600">
                Foto de referencia enviada
              </p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={order.reference_image_url}
                alt="Foto de referencia"
                className="mx-auto max-h-60 rounded-xl object-contain"
              />
            </div>
          )}

          <div className="mt-4 space-y-2 border-t border-slate-300 pt-4 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-600">
                Base ({order.lbs} lb ×{' '}
                {formatCurrency(order.unit_price_per_lb, currency, locale)})
              </span>
              <span className="font-semibold">
                {formatCurrency(order.base_total, currency, locale)}
              </span>
            </div>
            {order.addons_snapshot.map((addon) => (
              <div key={addon.addon_id} className="flex justify-between text-xs">
                <span className="text-slate-600">
                  {addon.name}
                  {addon.pricing_type === 'per_unit' ? ` × ${addon.quantity}` : ''}
                </span>
                <span>+{formatCurrency(addon.line_total, currency, locale)}</span>
              </div>
            ))}
            {order.applied_rush_fee > 0 && (
              <div className="flex justify-between text-xs text-amber-800">
                <span>Recargo urgencia</span>
                <span>
                  +{formatCurrency(order.applied_rush_fee, currency, locale)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-900">
              <span>Total final</span>
              <span>
                {formatCurrency(order.calculated_total, currency, locale)}
              </span>
            </div>
            <div className="flex justify-between text-xs font-semibold text-emerald-800">
              <span>Anticipo aprobado</span>
              <span>
                {formatCurrency(order.deposit_paid_amount, currency, locale)}
              </span>
            </div>
            <div className="flex justify-between text-sm font-bold text-amber-900">
              <span>Saldo pendiente</span>
              <span>{formatCurrency(remainingBalance, currency, locale)}</span>
            </div>
          </div>

          {whatsappContactUrl && (
            <a
              href={whatsappContactUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-emerald-700"
            >
              <MessageCircle className="h-4 w-4" />
              Escribir por WhatsApp a {bakery?.name}
              <ExternalLink className="h-4 w-4" />
            </a>
          )}
        </section>

        {/* Historial público resumido */}
        {auditLogs.length > 0 && (
          <section className="rounded-xl border border-slate-300 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Clock className="h-4 w-4 text-amber-700" />
              Historial del pedido
            </h2>
            <ul className="mt-3 space-y-2.5">
              {auditLogs.map((log) => (
                <li
                  key={log.id}
                  className="border-l-2 border-amber-300 pl-3 text-xs"
                >
                  <p className="font-semibold text-slate-900">
                    {log.new_status
                      ? ORDER_STATUS_LABELS[log.new_status]
                      : log.action}{' '}
                    <span className="font-normal text-slate-600">
                      · {formatDeliveryDate(log.created_at, locale)}
                    </span>
                  </p>
                  {log.reason && (
                    <p className="mt-0.5 text-slate-600">{log.reason}</p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
