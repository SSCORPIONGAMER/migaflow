'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  ImagePlus,
  Info,
  Loader2,
  MessageCircle,
  Minus,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  CAKE_FLAVOR_OPTIONS,
  COMMON_ALLERGY_CHIPS,
  FILLING_FLAVOR_OPTIONS,
} from '@/lib/demo-data';
import {
  COMMERCIAL_LB_OPTIONS,
  formatCurrency,
  formatDeliveryDate,
  formatLbsLabel,
  getDefaultDeliveryInputValue,
} from '@/lib/format';
import {
  evaluateOrderQuote,
  pricingRuleToQuoteRules,
} from '@/lib/quote-engine';
import {
  getSupabaseBrowserClient,
  ORDER_REFERENCES_BUCKET,
} from '@/lib/supabase/client';
import { buildQuoteWhatsAppUrl } from '@/lib/whatsapp';
import {
  ADDON_CATEGORY_LABELS,
  COVERAGE_LABELS,
  MOISTURE_LABELS,
  ORDER_STATUS_LABELS,
  type AddonCategory,
  type CoverageType,
  type CustomOrder,
  type MoistureLevel,
  type PublicBakeryBundle,
} from '@/types/database';
import { CoverageVisualCard } from './CoverageVisualCard';

interface QuoteFormClientProps {
  bundle: PublicBakeryBundle;
}

const PRICING_TYPE_LABEL = {
  flat: 'pago único',
  per_lb: 'por libra',
  per_unit: 'por unidad',
} as const;

const MAX_UPLOAD_MB = 5;

export function QuoteFormClient({ bundle }: QuoteFormClientProps) {
  const { bakery, pricingRules, addons, source } = bundle;
  const currency = bakery.currency || 'COP';
  const locale = bakery.locale || 'es-CO';

  const defaultCoverage =
    pricingRules.find((r) => r.coverage_type === 'cream')?.coverage_type ??
    pricingRules[0]?.coverage_type ??
    'cream';

  const [coverage, setCoverage] = useState<CoverageType>(defaultCoverage);
  const [tierWeights, setTierWeights] = useState<number[]>([2]);
  const [moistureLevel, setMoistureLevel] = useState<MoistureLevel>('dry');
  const [intenseColorAcknowledged, setIntenseColorAcknowledged] = useState<boolean>(false);
  const [requestedPortions, setRequestedPortions] = useState<number>(20);

  const lbs = useMemo(
    () => Math.round(tierWeights.reduce((acc, w) => acc + w, 0) * 100) / 100,
    [tierWeights]
  );
  const maxAllowedTiers = moistureLevel === 'dry' ? 5 : 2;
  const [deliveryLocal, setDeliveryLocal] = useState<string>(() =>
    getDefaultDeliveryInputValue(72)
  );
  const [cakeFlavor, setCakeFlavor] = useState<string>(CAKE_FLAVOR_OPTIONS[0]);
  const [fillingFlavor, setFillingFlavor] = useState<string>(
    FILLING_FLAVOR_OPTIONS[0]
  );
  const [dedicationText, setDedicationText] = useState<string>('');
  const [selectedAllergyChips, setSelectedAllergyChips] = useState<string[]>([]);
  const [allergyNotes, setAllergyNotes] = useState<string>('');
  const [selectedAddons, setSelectedAddons] = useState<Record<string, number>>({});

  // Candado visual Crema vs. Pastillaje
  const [referenceFile, setReferenceFile] = useState<File | null>(null);
  const [referencePreviewUrl, setReferencePreviewUrl] = useState<string | null>(null);
  const [referenceError, setReferenceError] = useState<string | null>(null);
  const [suspectedFondantImage, setSuspectedFondantImage] = useState<boolean>(false);
  const [mismatchAcknowledged, setMismatchAcknowledged] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Cliente
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [customerNotes, setCustomerNotes] = useState<string>('');

  // Envío y confirmación
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<CustomOrder | null>(null);
  const [createdOrderPersisted, setCreatedOrderPersisted] = useState<boolean>(false);
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState<boolean>(false);

  // Evitar desajuste de hidratación al inicializar fecha en cliente
  const [mounted, setMounted] = useState<boolean>(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    return () => {
      if (referencePreviewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(referencePreviewUrl);
      }
    };
  }, [referencePreviewUrl]);

  const activeRule = useMemo(
    () =>
      pricingRules.find((r) => r.coverage_type === coverage) ?? pricingRules[0],
    [pricingRules, coverage]
  );

  const selectedAddonInputs = useMemo(() => {
    return Object.entries(selectedAddons)
      .filter(([, qty]) => qty > 0)
      .map(([addonId, qty]) => {
        const addon = addons.find((a) => a.id === addonId);
        if (!addon) return null;
        return {
          id: addon.id,
          name: addon.name,
          pricing_type: addon.pricing_type,
          price: Number(addon.price),
          quantity: qty,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [selectedAddons, addons]);

  const deliveryIso = useMemo(() => {
    const parsed = new Date(deliveryLocal);
    return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
  }, [deliveryLocal]);

  const blockedDateWarning = useMemo(() => {
    if (!deliveryIso) return null;
    const dayKey = deliveryIso.slice(0, 10);
    if (bakery.blocked_dates.includes(dayKey)) {
      return `La fecha ${dayKey} figura como cerrada/sin agenda. Puedes enviarlo y el encargado revisará si existe excepción.`;
    }
    return null;
  }, [deliveryIso, bakery.blocked_dates]);

  const quote = useMemo(() => {
    if (!activeRule) return null;
    return evaluateOrderQuote(
      {
        coverage,
        lbs,
        tiers: tierWeights,
        moistureLevel,
        requestedPortions,
        deliveryDateTime: deliveryIso,
        addons: selectedAddonInputs,
        hasReferenceImage: Boolean(referencePreviewUrl),
        suspectedFondantImage,
        mismatchAcknowledged,
      },
      pricingRuleToQuoteRules(activeRule)
    );
  }, [
    activeRule,
    coverage,
    lbs,
    tierWeights,
    moistureLevel,
    requestedPortions,
    deliveryIso,
    selectedAddonInputs,
    referencePreviewUrl,
    suspectedFondantImage,
    mismatchAcknowledged,
  ]);

  const allWarnings = useMemo(() => {
    const list = [...(quote?.warnings ?? [])];
    if (blockedDateWarning) {
      list.push({
        code: 'INVALID_DELIVERY_DATE' as const,
        severity: 'critical' as const,
        field: 'delivery_datetime' as const,
        message: blockedDateWarning,
      });
    }
    return list;
  }, [quote, blockedDateWarning]);

  const effectiveStatus =
    allWarnings.length > 0 ? 'REVISION_ENCARGADO' : 'ESPERANDO_ANTICIPO';

  function handleCoverageChange(next: CoverageType) {
    setCoverage(next);
    if (next !== 'cream') {
      setMismatchAcknowledged(false);
      setIntenseColorAcknowledged(false);
    }
  }

  function handleTierCountChange(count: number) {
    const clampedCount = Math.min(maxAllowedTiers, Math.max(1, count));
    setTierWeights((prev) => {
      const next = prev.slice(0, clampedCount);
      while (next.length < clampedCount) {
        const below = next[next.length - 1] ?? 2;
        const suggested =
          [...COMMERCIAL_LB_OPTIONS]
            .reverse()
            .find((o) => o.value < below)?.value ?? below;
        next.push(Math.min(below, suggested));
      }
      return next;
    });
  }

  function handleTierWeightChange(index: number, nextWeight: number) {
    setTierWeights((prev) => {
      const next = [...prev];
      const belowWeight = index > 0 ? next[index - 1] : 5;
      next[index] = Math.min(belowWeight, nextWeight);
      // Ajustar pisos superiores si quedaran más pesados que este piso
      for (let i = index + 1; i < next.length; i += 1) {
        if (next[i] > next[i - 1]) {
          next[i] = next[i - 1];
        }
      }
      return next;
    });
  }

  function handleMoistureChange(nextMoisture: MoistureLevel) {
    setMoistureLevel(nextMoisture);
    if (nextMoisture !== 'dry') {
      setTierWeights((prev) => (prev.length > 2 ? prev.slice(0, 2) : prev));
    }
  }

  function toggleAddon(addonId: string) {
    setSelectedAddons((prev) => {
      const next = { ...prev };
      if (next[addonId]) {
        delete next[addonId];
      } else {
        next[addonId] = 1;
      }
      return next;
    });
  }

  function adjustAddonQuantity(addonId: string, delta: number) {
    setSelectedAddons((prev) => {
      const current = prev[addonId] ?? 0;
      const updated = current + delta;
      const next = { ...prev };
      if (updated <= 0) {
        delete next[addonId];
      } else {
        next[addonId] = Math.min(20, updated);
      }
      return next;
    });
  }

  function toggleAllergyChip(chip: string) {
    setSelectedAllergyChips((prev) =>
      prev.includes(chip) ? prev.filter((item) => item !== chip) : [...prev, chip]
    );
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    setReferenceError(null);
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setReferenceError('Sube una imagen válida (JPG, PNG o WebP).');
      return;
    }
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setReferenceError(`La imagen supera el máximo de ${MAX_UPLOAD_MB} MB.`);
      return;
    }

    if (referencePreviewUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(referencePreviewUrl);
    }
    setReferenceFile(file);
    setReferencePreviewUrl(URL.createObjectURL(file));
    setMismatchAcknowledged(false);
  }

  function clearReferenceImage() {
    if (referencePreviewUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(referencePreviewUrl);
    }
    setReferenceFile(null);
    setReferencePreviewUrl(null);
    setReferenceError(null);
    setSuspectedFondantImage(false);
    setMismatchAcknowledged(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  async function uploadReferenceIfPossible(): Promise<{
    url: string | null;
    path: string | null;
  }> {
    if (!referenceFile) {
      return { url: null, path: null };
    }

    const supabase = getSupabaseBrowserClient();
    if (supabase && source === 'supabase') {
      const ext = referenceFile.name.split('.').pop() || 'jpg';
      const filePath = `${bakery.id}/refs/${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}.${ext}`;

      const { error } = await supabase.storage
        .from(ORDER_REFERENCES_BUCKET)
        .upload(filePath, referenceFile, {
          cacheControl: '3600',
          upsert: false,
        });

      if (!error) {
        const { data: publicUrlData } = supabase.storage
          .from(ORDER_REFERENCES_BUCKET)
          .getPublicUrl(filePath);
        return { url: publicUrlData.publicUrl, path: filePath };
      }

      console.warn('[QuoteForm] Upload fallback mock:', error.message);
    }

    // Mock local cuando no hay .env.local o el bucket es privado sin signed URL
    return {
      url: referencePreviewUrl,
      path: `${bakery.id}/mock/${referenceFile.name}`,
    };
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);

    if (!customerName.trim() || !customerPhone.trim()) {
      setSubmitError('Ingresa tu nombre y número de WhatsApp para continuar.');
      return;
    }

    if (!deliveryIso) {
      setSubmitError('Selecciona una fecha y hora de entrega.');
      return;
    }

    setSubmitting(true);
    try {
      const uploaded = await uploadReferenceIfPossible();
      const combinedAllergies = [
        ...selectedAllergyChips,
        allergyNotes.trim(),
      ]
        .filter(Boolean)
        .join(' · ');

      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bakery_slug: bakery.slug,
          coverage_type: coverage,
          lbs,
          tiers: tierWeights,
          moisture_level: moistureLevel,
          requested_portions: requestedPortions,
          delivery_datetime: deliveryIso,
          cake_flavor: cakeFlavor,
          filling_flavor: fillingFlavor,
          dedication_text: dedicationText,
          allergies: combinedAllergies,
          customer_name: customerName,
          customer_phone: customerPhone,
          customer_notes: customerNotes,
          selected_addons: selectedAddonInputs.map((a) => ({
            addon_id: a.id,
            quantity: a.quantity,
          })),
          has_reference_image: Boolean(referencePreviewUrl),
          reference_image_url: uploaded.url,
          reference_image_path: uploaded.path,
          suspected_fondant_image: suspectedFondantImage,
          mismatch_acknowledged: mismatchAcknowledged,
          intense_color_acknowledged:
            coverage === 'cream' && intenseColorAcknowledged,
        }),
      });

      const payload = (await response.json()) as {
        order?: CustomOrder;
        persisted?: boolean;
        error?: string;
      };

      if (!response.ok || !payload.order) {
        setSubmitError(payload.error || 'No se pudo enviar el pedido.');
        return;
      }

      setCreatedOrder(payload.order);
      setCreatedOrderPersisted(Boolean(payload.persisted));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setSubmitError('Error de conexión. Intenta nuevamente.');
    } finally {
      setSubmitting(false);
    }
  }

  function resetForNewOrder() {
    setCreatedOrder(null);
    setSubmitError(null);
    clearReferenceImage();
    setSelectedAddons({});
    setDedicationText('');
    setCustomerNotes('');
  }

  // =========================================================================
  // Vista de confirmación tras envío (con WhatsApp cero-API y link /p/[code])
  // =========================================================================
  if (createdOrder) {
    const appOrigin =
      typeof window !== 'undefined'
        ? window.location.origin
        : process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

    const whatsappUrl = buildQuoteWhatsAppUrl({
      phone: bakery.whatsapp_phone,
      baseUrl: appOrigin,
      bakeryName: bakery.name,
      orderCode: createdOrder.order_code,
      customerName: createdOrder.customer_name,
      coverageType: createdOrder.coverage_type,
      lbs: createdOrder.lbs,
      deliveryDateLabel: formatDeliveryDate(createdOrder.delivery_datetime, locale),
      calculatedTotal: createdOrder.calculated_total,
      depositRequired: createdOrder.deposit_required,
      status: createdOrder.status,
      currency,
      locale,
    });

    const isReview = createdOrder.status === 'REVISION_ENCARGADO';

    return (
      <main className="mx-auto max-w-2xl px-4 py-8 pb-20 sm:px-6">
        <div className="rounded-xl border border-slate-300 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
                isReview
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {isReview ? (
                <AlertTriangle className="h-6 w-6" />
              ) : (
                <CheckCircle2 className="h-6 w-6" />
              )}
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                {bakery.name} · Pedido registrado
              </p>
              <h1 className="mt-0.5 text-2xl font-bold text-slate-900">
                Código #{createdOrder.order_code}
              </h1>
              <span
                className={`mt-2 inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                  isReview
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-emerald-100 text-emerald-900'
                }`}
              >
                {ORDER_STATUS_LABELS[createdOrder.status]}
              </span>
            </div>
          </div>

          {(source === 'demo' || !createdOrderPersisted) && (
            <div className="mt-5 flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-slate-800">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                <strong>Modo demo local:</strong> el servidor recalculó el precio
                y guardó el pedido localmente para que puedas abrirlo en{' '}
                <code className="font-mono">/p/{createdOrder.order_code}</code> y{' '}
                <code className="font-mono">/admin</code> sin configurar{' '}
                <code className="font-mono">.env.local</code>.
              </p>
            </div>
          )}

          {isReview && createdOrder.filter_warnings.length > 0 && (
            <div className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4">
              <p className="text-sm font-bold text-amber-950">
                Tu pedido SÍ fue recibido (enviado a revisión del encargado):
              </p>
              <ul className="mt-2 space-y-1.5 text-xs text-amber-900">
                {createdOrder.filter_warnings.map((w, idx) => (
                  <li key={`${w.code}-${idx}`} className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{w.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-6 space-y-2 rounded-xl bg-slate-50 p-4 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-600">Cobertura</span>
              <span className="font-semibold text-slate-900">
                {COVERAGE_LABELS[createdOrder.coverage_type]} ({createdOrder.lbs} lb ·{' '}
                {createdOrder.requested_portions} porc.)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Sabores</span>
              <span className="text-right font-medium text-slate-900">
                {createdOrder.cake_flavor} / {createdOrder.filling_flavor}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Entrega</span>
              <span className="font-medium text-slate-900">
                {formatDeliveryDate(createdOrder.delivery_datetime, locale)}
              </span>
            </div>
            {createdOrder.addons_snapshot.length > 0 && (
              <div className="border-t border-slate-300 pt-2">
                <p className="mb-1 text-xs font-semibold text-slate-600">
                  Snapshot de extras
                </p>
                {createdOrder.addons_snapshot.map((item) => (
                  <div
                    key={item.addon_id}
                    className="flex justify-between text-xs text-slate-900"
                  >
                    <span>
                      {item.name}
                      {item.pricing_type === 'per_unit' ? ` (x${item.quantity})` : ''}
                    </span>
                    <span>{formatCurrency(item.line_total, currency, locale)}</span>
                  </div>
                ))}
              </div>
            )}
            {createdOrder.applied_rush_fee > 0 && (
              <div className="flex justify-between text-xs text-amber-800">
                <span>Recargo por urgencia</span>
                <span>
                  {formatCurrency(createdOrder.applied_rush_fee, currency, locale)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-300 pt-2 text-base font-bold text-slate-900">
              <span>Total cotizado</span>
              <span>
                {formatCurrency(createdOrder.calculated_total, currency, locale)}
              </span>
            </div>
            <div className="flex justify-between text-sm font-semibold text-amber-800">
              <span>Anticipo requerido ({createdOrder.deposit_percentage}%)</span>
              <span>
                {formatCurrency(createdOrder.deposit_required, currency, locale)}
              </span>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-3">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700"
            >
              <MessageCircle className="h-5 w-5" />
              Enviar cotización por WhatsApp
              <ExternalLink className="h-4 w-4" />
            </a>

            <Link
              href={`/p/${createdOrder.order_code}`}
              className="inline-flex w-full items-center justify-between rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-950 transition hover:bg-amber-100"
            >
              <span>
                Abrir seguimiento y comprobante:{' '}
                <code className="font-mono font-bold">/p/{createdOrder.order_code}</code>
              </span>
              <ExternalLink className="h-4 w-4 shrink-0" />
            </Link>

            <button
              type="button"
              onClick={resetForNewOrder}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-50"
            >
              Cotizar otro pedido
            </button>
          </div>
        </div>
      </main>
    );
  }

  // =========================================================================
  // Formulario principal /[slug]
  // =========================================================================
  return (
    <div className="min-h-screen pb-32 lg:pb-16">
      {/* Header oscuro unificado */}
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="min-w-0">
            <Link
              href="/"
              className="block truncate text-base font-bold tracking-tight text-white hover:text-slate-200"
            >
              {bakery.name}
            </Link>
            <p className="text-xs text-slate-400">
              Cotizador oficial · Cupo sujeto a anticipo del {activeRule?.deposit_percentage ?? bakery.deposit_percentage}%
            </p>
          </div>
          {source === 'demo' && (
            <span className="shrink-0 rounded-md bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-amber-400 ring-1 ring-slate-700">
              Demo local
            </span>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        <form onSubmit={handleSubmit} className="grid gap-6 lg:grid-cols-12">
          {/* Columna principal (pasos guiados) */}
          <div className="space-y-6 lg:col-span-8">
            {/* Paso 1: Cobertura obligatoria */}
            <section className="rounded-xl border border-slate-300 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                  1
                </span>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Elige el tipo de cobertura *
                  </h2>
                  <p className="text-xs text-slate-600">
                    Define textura, precio por libra y si admite figuras 3D.
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {pricingRules.map((rule) => (
                  <CoverageVisualCard
                    key={rule.id}
                    rule={rule}
                    selected={coverage === rule.coverage_type}
                    currency={currency}
                    locale={locale}
                    onSelect={handleCoverageChange}
                  />
                ))}
              </div>

              {coverage === 'cream' && (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={intenseColorAcknowledged}
                      onChange={(e) => setIntenseColorAcknowledged(e.target.checked)}
                      className="mt-0.5 h-5 w-5 rounded border-amber-500 text-amber-700 focus:ring-amber-500"
                    />
                    <div className="text-xs leading-snug text-slate-900">
                      <span className="font-bold">
                        ¿Tu decoración lleva colores muy fuertes (negro, rojo, azul rey, vinotinto)?
                      </span>
                      {intenseColorAcknowledged && (
                        <p className="mt-1.5 rounded-xl bg-white/90 px-3 py-2 text-[11px] font-medium text-amber-950 ring-1 ring-amber-300">
                          Aviso de pigmento: los colores muy intensos en crema requieren
                          alta carga de colorante, por lo que pueden modificar levemente
                          el sabor o teñir boca y labios al servir. Si prefieres evitarlo,
                          considera tonos pastel o cobertura en pastillaje.
                        </p>
                      )}
                    </div>
                  </label>
                </div>
              )}
            </section>

            {/* Paso 2: Pisos, humedad del bizcocho, peso en fracciones y fecha */}
            <section className="rounded-xl border border-slate-300 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                  2
                </span>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Pisos, humedad, tamaño y entrega
                  </h2>
                  <p className="text-xs text-slate-600">
                    Total actual: <strong>{formatLbsLabel(lbs)}</strong> · Mín. sugerido:{' '}
                    {formatLbsLabel(Number(activeRule?.min_lbs ?? 1))} · Anticipación:{' '}
                    {activeRule?.min_lead_hours ?? bakery.min_lead_hours} h.
                  </p>
                </div>
              </div>

              <div className="mt-4 space-y-5">
                {/* Humedad del bizcocho (Candado máx. 2 pisos si remojado/semirremojado) */}
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Humedad del bizcocho *
                  </p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    {(['dry', 'semi_soaked', 'soaked'] as MoistureLevel[]).map((level) => {
                      const active = moistureLevel === level;
                      return (
                        <button
                          key={level}
                          type="button"
                          onClick={() => handleMoistureChange(level)}
                          className={`rounded-xl border px-3 py-2.5 text-left text-xs font-bold transition ${
                            active
                              ? 'border-amber-700 bg-amber-50 text-amber-950 ring-2 ring-amber-200'
                              : 'border-slate-300 bg-white text-slate-600 hover:border-amber-400'
                          }`}
                        >
                          {MOISTURE_LABELS[level]}
                        </button>
                      );
                    })}
                  </div>
                  {moistureLevel !== 'dry' && (
                    <p className="mt-2 flex items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Por estabilidad estructural, los bizcochos remojados o semirremojados
                      admiten máximo 2 pisos.
                    </p>
                  )}
                </div>

                {/* Número de pisos (1..5, bloqueado >2 si remojado/semirremojado) */}
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Número de pisos *
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {[1, 2, 3, 4, 5].map((count) => {
                      const disabled = count > maxAllowedTiers;
                      const active = tierWeights.length === count;
                      return (
                        <button
                          key={count}
                          type="button"
                          disabled={disabled}
                          onClick={() => handleTierCountChange(count)}
                          className={`min-w-[68px] rounded-xl border px-3.5 py-2.5 text-xs font-bold transition ${
                            disabled
                              ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 line-through'
                              : active
                                ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                                : 'border-slate-300 bg-white text-slate-900 hover:border-amber-400'
                          }`}
                        >
                          {count} {count === 1 ? 'piso' : 'pisos'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selector de libras en fracciones comerciales (1 piso o multipiso) */}
                <div className="space-y-3">
                  {tierWeights.map((weight, idx) => {
                    const maxForThisTier = idx === 0 ? 5 : tierWeights[idx - 1];
                    return (
                      <div
                        key={`tier-${idx}`}
                        className="rounded-xl border border-slate-200 bg-slate-50 p-3.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900">
                            {tierWeights.length === 1
                              ? 'Peso de la torta (fracciones comerciales) *'
                              : `Piso ${idx + 1}${idx === 0 ? ' (Base)' : idx === tierWeights.length - 1 ? ' (Superior)' : ''}`}
                          </span>
                          <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-amber-800 ring-1 ring-amber-200">
                            {formatLbsLabel(weight)}
                          </span>
                        </div>

                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {COMMERCIAL_LB_OPTIONS.map((opt) => {
                            const disabled = opt.value > maxForThisTier;
                            const active = Math.abs(weight - opt.value) < 0.01;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                disabled={disabled}
                                onClick={() => handleTierWeightChange(idx, opt.value)}
                                className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                                  disabled
                                    ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
                                    : active
                                      ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                                      : 'border-slate-300 bg-white text-slate-900 hover:border-amber-500'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                        {idx > 0 && (
                          <p className="mt-1.5 text-[11px] text-slate-600">
                            Máximo permitido en este piso: {formatLbsLabel(maxForThisTier)}{' '}
                            (no puede superar al piso inferior).
                          </p>
                        )}
                      </div>
                    );
                  })}
                  <p className="text-[11px] text-slate-600">
                    Total combinado: <strong>{formatLbsLabel(lbs)}</strong> · Rinde aprox.{' '}
                    <strong>{quote?.maxRecommendedPortions ?? 0} porciones</strong>.
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="portions"
                      className="flex items-center gap-1 text-xs font-semibold text-slate-900"
                    >
                      <Users className="h-3.5 w-3.5 text-amber-700" />
                      Porciones estimadas *
                    </label>
                    <input
                      id="portions"
                      type="number"
                      min="1"
                      value={requestedPortions}
                      onChange={(e) =>
                        setRequestedPortions(Math.max(1, Math.floor(Number(e.target.value) || 1)))
                      }
                      className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 px-3 text-base font-semibold text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-200"
                    />
                    {quote && requestedPortions > quote.maxRecommendedPortions && (
                      <p className="mt-1 text-[11px] font-medium text-amber-800">
                        Supera el rendimiento sugerido; se enviará a revisión sin bloquear tu pedido.
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="delivery"
                      className="flex items-center gap-1 text-xs font-semibold text-slate-900"
                    >
                      <CalendarClock className="h-3.5 w-3.5 text-amber-700" />
                      Fecha y hora deseada de entrega *
                    </label>
                    <input
                      id="delivery"
                      type="datetime-local"
                      value={mounted ? deliveryLocal : ''}
                      onChange={(e) => setDeliveryLocal(e.target.value)}
                      required
                      className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 px-3 text-sm font-medium text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-200"
                    />
                  </div>
                </div>

                {quote?.isRushOrder && (
                  <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      Pedido urgente ({Math.max(0, Math.round(quote.hoursUntilDelivery))} h de
                      anticipación). Se suma recargo de{' '}
                      <strong>
                        {formatCurrency(quote.appliedRushFee, currency, locale)}
                      </strong>{' '}
                      y el encargado confirmará cupo de horno.
                    </span>
                  </div>
                )}
              </div>
            </section>

            {/* Paso 3: Sabores, rellenos, dedicatoria y alergias */}
            <section className="rounded-xl border border-slate-300 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                  3
                </span>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Sabores, dedicatoria y alergias
                  </h2>
                  <p className="text-xs text-slate-600">
                    Esta ficha llega limpia al taller sin teléfonos ni precios.
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="cakeFlavor"
                    className="block text-xs font-semibold text-slate-900"
                  >
                    Sabor del bizcocho *
                  </label>
                  <select
                    id="cakeFlavor"
                    value={cakeFlavor}
                    onChange={(e) => setCakeFlavor(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-200"
                  >
                    {CAKE_FLAVOR_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="fillingFlavor"
                    className="block text-xs font-semibold text-slate-900"
                  >
                    Relleno *
                  </label>
                  <select
                    id="fillingFlavor"
                    value={fillingFlavor}
                    onChange={(e) => setFillingFlavor(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-200"
                  >
                    {FILLING_FLAVOR_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="dedication"
                      className="text-xs font-semibold text-slate-900"
                    >
                      Mensaje / dedicatoria en la torta (opcional)
                    </label>
                    <span className="text-[11px] text-slate-600">
                      {dedicationText.length}/60
                    </span>
                  </div>
                  <input
                    id="dedication"
                    type="text"
                    maxLength={60}
                    placeholder="Ej: ¡Feliz cumple 30, Valentina!"
                    value={dedicationText}
                    onChange={(e) => setDedicationText(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-200"
                  />
                </div>

                <div className="sm:col-span-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-red-800">
                    <ShieldAlert className="h-4 w-4 text-red-600" />
                    Alergias o intolerancias (aparece en ROJO en taller)
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {COMMON_ALLERGY_CHIPS.map((chip) => {
                      const active = selectedAllergyChips.includes(chip);
                      return (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => toggleAllergyChip(chip)}
                          className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                            active
                              ? 'bg-red-600 text-white ring-2 ring-red-200'
                              : 'bg-red-50/60 text-red-900 ring-1 ring-red-200 hover:bg-red-100'
                          }`}
                        >
                          {chip}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    placeholder="Otro detalle de alergia o restricción alimentaria..."
                    value={allergyNotes}
                    onChange={(e) => setAllergyNotes(e.target.value)}
                    className="mt-2.5 h-10 w-full rounded-xl border border-red-200 bg-red-50/20 px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-100"
                  />
                </div>
              </div>
            </section>

            {/* Paso 4: Extras agrupados (Decoración vs Mesa dulce) */}
            <section className="rounded-xl border border-slate-300 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                  4
                </span>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Extras y adicionales de mesa dulce
                  </h2>
                  <p className="text-xs text-slate-600">
                    Decoración de torta y acompañantes de panadería con precios finales (COP).
                  </p>
                </div>
              </div>

              <div className="mt-5 space-y-6">
                {(['decoration', 'bakery'] as AddonCategory[]).map((category) => {
                  const categoryAddons = addons.filter(
                    (a) => (a.category ?? 'decoration') === category
                  );
                  if (categoryAddons.length === 0) return null;
                  return (
                    <div key={category}>
                      <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                        {ADDON_CATEGORY_LABELS[category]}
                      </h3>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {categoryAddons.map((addon) => {
                          const qty = selectedAddons[addon.id] ?? 0;
                          const isSelected = qty > 0;
                          const effectiveLine =
                            addon.pricing_type === 'per_lb'
                              ? Number(addon.price) * lbs
                              : addon.pricing_type === 'per_unit'
                                ? Number(addon.price) * Math.max(1, qty)
                                : Number(addon.price);

                          return (
                            <div
                              key={addon.id}
                              className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                                isSelected
                                  ? 'border-amber-700 bg-amber-50/60 ring-1 ring-amber-600/30'
                                  : 'border-slate-300 bg-white hover:border-amber-300'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p className="text-sm font-bold text-slate-900">
                                    {addon.name}
                                  </p>
                                  <p className="mt-0.5 text-[11px] font-medium text-amber-800">
                                    {formatCurrency(Number(addon.price), currency, locale)} ·{' '}
                                    {PRICING_TYPE_LABEL[addon.pricing_type]}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => toggleAddon(addon.id)}
                                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                                    isSelected
                                      ? 'bg-amber-700 text-white'
                                      : 'bg-slate-50 text-slate-900 ring-1 ring-slate-300 hover:bg-amber-100'
                                  }`}
                                >
                                  {isSelected ? 'Quitar' : 'Agregar'}
                                </button>
                              </div>

                              {addon.description && (
                                <p className="mt-2 text-xs leading-relaxed text-slate-600">
                                  {addon.description}
                                </p>
                              )}

                              {isSelected && (
                                <div className="mt-3 flex items-center justify-between border-t border-amber-200/70 pt-2.5">
                                  {addon.pricing_type === 'per_unit' ? (
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => adjustAddonQuantity(addon.id, -1)}
                                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-amber-300 bg-white text-amber-900"
                                        aria-label={`Menos ${addon.name}`}
                                      >
                                        <Minus className="h-3.5 w-3.5" />
                                      </button>
                                      <span className="min-w-6 text-center text-sm font-bold text-slate-900">
                                        {qty}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => adjustAddonQuantity(addon.id, 1)}
                                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-amber-300 bg-white text-amber-900"
                                        aria-label={`Más ${addon.name}`}
                                      >
                                        <Plus className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="text-[11px] font-medium text-slate-600">
                                      {addon.pricing_type === 'per_lb'
                                        ? `Calculado para ${formatLbsLabel(lbs)}`
                                        : 'Incluido en el pedido'}
                                    </span>
                                  )}
                                  <span className="text-xs font-bold text-amber-900">
                                    +{formatCurrency(effectiveLine, currency, locale)}
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Paso 5: Foto de referencia + CANDADO VISUAL CREMA VS PASTILLAJE */}
            <section className="rounded-xl border border-slate-300 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                  5
                </span>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Foto de referencia y candado visual
                  </h2>
                  <p className="text-xs text-slate-600">
                    Evita malentendidos entre acabado en crema y pastillaje/fondant.
                  </p>
                </div>
              </div>

              <div className="mt-4">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                  id="reference-upload"
                />

                {!referencePreviewUrl ? (
                  <label
                    htmlFor="reference-upload"
                    className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-5 py-8 text-center transition hover:border-amber-600 hover:bg-amber-50/40"
                  >
                    <ImagePlus className="h-8 w-8 text-amber-700" />
                    <span className="mt-2 text-sm font-semibold text-slate-900">
                      Toca para subir foto de inspiración (opcional)
                    </span>
                    <span className="mt-0.5 text-xs text-slate-600">
                      JPG, PNG o WebP · Máximo {MAX_UPLOAD_MB} MB
                      {source === 'demo' ? ' · Vista previa local mockeada' : ''}
                    </span>
                  </label>
                ) : (
                  <div className="space-y-4">
                    <div className="relative overflow-hidden rounded-xl border border-slate-300 bg-slate-50">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={referencePreviewUrl}
                        alt="Referencia de diseño subida por el cliente"
                        className="max-h-72 w-full object-contain"
                      />
                      <button
                        type="button"
                        onClick={clearReferenceImage}
                        className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-slate-900/80 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur transition hover:bg-slate-900"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Quitar
                      </button>
                    </div>

                    {/* Aviso obligatorio al subir foto */}
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
                      <label className="flex cursor-pointer items-start gap-3">
                        <input
                          type="checkbox"
                          checked={suspectedFondantImage}
                          onChange={(e) => setSuspectedFondantImage(e.target.checked)}
                          className="mt-0.5 h-5 w-5 rounded border-amber-500 text-amber-700 focus:ring-amber-500"
                        />
                        <div className="text-sm leading-snug text-amber-950">
                          <span className="font-bold">
                            ¿Tu foto muestra bordes lisos rígidos, figuras 3D o letras moldeadas? Eso es pastillaje.
                          </span>
                          <p className="mt-1 text-xs text-amber-900">
                            Marca esta casilla si la foto que subiste tiene ese tipo de acabado.
                          </p>
                        </div>
                      </label>

                      {coverage === 'cream' && suspectedFondantImage && (
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-amber-200 pt-3">
                          <button
                            type="button"
                            onClick={() => handleCoverageChange('fondant')}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-700 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-amber-700"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            Cambiar cobertura a Pastillaje / Fondant
                          </button>
                          <span className="text-[11px] text-amber-900">
                            o continúa en crema confirmando la casilla inferior.
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Casilla obligatoria cuando elige Crema con foto */}
                    {coverage === 'cream' && (
                      <div
                        className={`rounded-xl border p-4 transition ${
                          mismatchAcknowledged
                            ? 'border-emerald-300 bg-emerald-50/70'
                            : 'border-red-200 bg-red-50/60'
                        }`}
                      >
                        <label className="flex cursor-pointer items-start gap-3">
                          <input
                            type="checkbox"
                            checked={mismatchAcknowledged}
                            onChange={(e) => setMismatchAcknowledged(e.target.checked)}
                            className="mt-0.5 h-5 w-5 rounded border-slate-400 text-emerald-700 focus:ring-emerald-500"
                          />
                          <div className="text-sm leading-snug text-slate-900">
                            <span className="font-semibold">
                              Entiendo que la foto es de referencia y el acabado final corresponde al material seleccionado (crema).
                            </span>
                            {!mismatchAcknowledged && suspectedFondantImage && (
                              <p className="mt-1 text-xs font-medium text-red-800">
                                Puedes enviar el pedido igual: se marcará automáticamente como{' '}
                                <strong>REVISION_ENCARGADO</strong> para proteger tu expectativa visual.
                              </p>
                            )}
                          </div>
                        </label>
                      </div>
                    )}
                  </div>
                )}

                {referenceError && (
                  <p className="mt-2 text-xs font-semibold text-red-700">
                    {referenceError}
                  </p>
                )}
              </div>
            </section>

            {/* Paso 6: Datos del cliente */}
            <section className="rounded-xl border border-slate-300 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                  6
                </span>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Tus datos de contacto
                  </h2>
                  <p className="text-xs text-slate-600">
                    Solo para enviarte el link de seguimiento y confirmar por WhatsApp.
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="customerName"
                    className="block text-xs font-semibold text-slate-900"
                  >
                    Nombre completo *
                  </label>
                  <input
                    id="customerName"
                    type="text"
                    required
                    placeholder="Ej: Laura Gómez"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-200"
                  />
                </div>

                <div>
                  <label
                    htmlFor="customerPhone"
                    className="block text-xs font-semibold text-slate-900"
                  >
                    WhatsApp (con código de país) *
                  </label>
                  <input
                    id="customerPhone"
                    type="tel"
                    required
                    placeholder="Ej: +57 300 555 0199"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-200"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="customerNotes"
                    className="block text-xs font-semibold text-slate-900"
                  >
                    Notas adicionales de diseño (colores, temática, horario)
                  </label>
                  <textarea
                    id="customerNotes"
                    rows={2}
                    placeholder="Ej: Tonos pastel rosa y dorado, recoger antes de las 4 p.m."
                    value={customerNotes}
                    onChange={(e) => setCustomerNotes(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-200"
                  />
                </div>
              </div>
            </section>
          </div>

          {/* Sidebar de resumen en desktop */}
          <aside className="hidden lg:col-span-4 lg:block">
            <div className="sticky top-24 rounded-xl border border-slate-300 bg-white p-6 shadow-sm">
              <h2 className="text-base font-bold text-slate-900">
                Resumen en vivo
              </h2>
              <p className="text-xs text-slate-600">
                Cálculo determinista · Sin sorpresas
              </p>

              {quote && (
                <>
                  <div className="mt-4 space-y-2.5 text-sm">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">
                        {COVERAGE_LABELS[coverage]} ({lbs} lb)
                      </span>
                      <span className="font-semibold text-slate-900">
                        {formatCurrency(quote.baseTotal, currency, locale)}
                      </span>
                    </div>

                    {quote.addonsSnapshot.map((item) => (
                      <div
                        key={item.addon_id}
                        className="flex justify-between gap-2 text-xs"
                      >
                        <span className="text-slate-600">
                          {item.name}
                          {item.pricing_type === 'per_unit'
                            ? ` × ${item.quantity}`
                            : ''}
                        </span>
                        <span className="font-medium text-slate-900">
                          +{formatCurrency(item.line_total, currency, locale)}
                        </span>
                      </div>
                    ))}

                    {quote.appliedRushFee > 0 && (
                      <div className="flex justify-between gap-2 text-xs font-medium text-amber-800">
                        <span>Recargo urgencia</span>
                        <span>
                          +{formatCurrency(quote.appliedRushFee, currency, locale)}
                        </span>
                      </div>
                    )}

                    <div className="border-t border-slate-300 pt-3">
                      <div className="flex justify-between text-lg font-bold text-slate-900">
                        <span>Total</span>
                        <span>
                          {formatCurrency(quote.calculatedTotal, currency, locale)}
                        </span>
                      </div>
                      <div className="mt-1.5 flex justify-between rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                        <span>Anticipo ({quote.depositPercentage}%)</span>
                        <span>
                          {formatCurrency(quote.depositRequired, currency, locale)}
                        </span>
                      </div>
                      <div className="mt-1.5 flex justify-between px-1 text-xs text-slate-600">
                        <span>Saldo contra entrega</span>
                        <span>
                          {formatCurrency(quote.remainingBalance, currency, locale)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Estado del primer filtro */}
                  <div
                    className={`mt-4 rounded-xl border p-3.5 text-xs ${
                      effectiveStatus === 'REVISION_ENCARGADO'
                        ? 'border-amber-300 bg-amber-50 text-amber-950'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-950'
                    }`}
                  >
                    <p className="font-bold">
                      {effectiveStatus === 'REVISION_ENCARGADO'
                        ? 'Se enviará a Revisión del Encargado'
                        : 'Listo para reservar agenda con anticipo'}
                    </p>
                    {allWarnings.length > 0 ? (
                      <ul className="mt-1.5 space-y-1">
                        {allWarnings.map((w, idx) => (
                          <li key={`${w.code}-${idx}`} className="flex gap-1.5">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{w.message}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-1">
                        Todas las reglas básicas se cumplen. El cupo se descuenta al
                        aprobar el anticipo.
                      </p>
                    )}
                  </div>
                </>
              )}

              {submitError && (
                <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                  {submitError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-5 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-amber-700 disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Calculando y enviando...
                  </>
                ) : effectiveStatus === 'REVISION_ENCARGADO' ? (
                  <>
                    Enviar a revisión
                    <ChevronRight className="h-4 w-4" />
                  </>
                ) : (
                  <>
                    Confirmar cotización
                    <ChevronRight className="h-4 w-4" />
                  </>
                )}
              </button>
              <p className="mt-2.5 text-center text-[11px] text-slate-600">
                No se cobra nada ahora. Recibirás tu código único y link de WhatsApp.
              </p>
            </div>
          </aside>

          {/* Barra fija inferior en móvil */}
          {quote && (
            <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-800 bg-slate-900 px-4 py-3 text-white shadow-[0_-4px_16px_rgba(15,23,42,0.16)] lg:hidden">
              {submitError && (
                <p className="mb-2 rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white">
                  {submitError}
                </p>
              )}
              <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setMobileSummaryOpen(true)}
                  className="min-w-0 text-left"
                >
                  <p className="text-[11px] font-medium text-slate-300">
                    Total · Anticipo{' '}
                    {formatCurrency(quote.depositRequired, currency, locale)}
                    {allWarnings.length > 0 && (
                      <span className="ml-1.5 font-bold text-amber-400">
                        ({allWarnings.length} aviso{allWarnings.length > 1 ? 's' : ''})
                      </span>
                    )}
                  </p>
                  <p className="truncate text-lg font-bold text-white">
                    {formatCurrency(quote.calculatedTotal, currency, locale)}{' '}
                    <span className="text-xs font-normal text-amber-400 underline">
                      Ver detalle
                    </span>
                  </p>
                </button>

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-amber-700 disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      {effectiveStatus === 'REVISION_ENCARGADO'
                        ? 'Enviar'
                        : 'Cotizar'}
                      <ChevronRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </form>
      </main>

      {/* Sheet de detalle en móvil */}
      {mobileSummaryOpen && quote && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-black/40 lg:hidden"
          onClick={() => setMobileSummaryOpen(false)}
        >
          <div
            className="max-h-[85vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 pb-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                Detalle de cotización
              </h3>
              <button
                type="button"
                onClick={() => setMobileSummaryOpen(false)}
                className="rounded-full bg-slate-100 p-1.5 text-slate-700"
                aria-label="Cerrar detalle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600">
                  {COVERAGE_LABELS[coverage]} ({lbs} lb)
                </span>
                <span className="font-semibold">
                  {formatCurrency(quote.baseTotal, currency, locale)}
                </span>
              </div>
              {quote.addonsSnapshot.map((item) => (
                <div key={item.addon_id} className="flex justify-between text-xs">
                  <span className="text-slate-600">
                    {item.name}
                    {item.pricing_type === 'per_unit' ? ` × ${item.quantity}` : ''}
                  </span>
                  <span>+{formatCurrency(item.line_total, currency, locale)}</span>
                </div>
              ))}
              {quote.appliedRushFee > 0 && (
                <div className="flex justify-between text-xs font-medium text-amber-800">
                  <span>Recargo por urgencia</span>
                  <span>
                    +{formatCurrency(quote.appliedRushFee, currency, locale)}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-300 pt-2.5 text-base font-bold">
                <span>Total</span>
                <span>{formatCurrency(quote.calculatedTotal, currency, locale)}</span>
              </div>
              <div className="flex justify-between rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                <span>Anticipo ({quote.depositPercentage}%)</span>
                <span>{formatCurrency(quote.depositRequired, currency, locale)}</span>
              </div>
            </div>

            {allWarnings.length > 0 && (
              <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                <p className="font-bold">Se enviará a Revisión del Encargado:</p>
                <ul className="mt-1 space-y-1">
                  {allWarnings.map((w, idx) => (
                    <li key={`${w.code}-${idx}`}>• {w.message}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
