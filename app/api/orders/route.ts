import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { demoCreateOrder } from '@/lib/demo-store';
import { evaluateOrderQuote, pricingRuleToQuoteRules } from '@/lib/quote-engine';
import { getBakeryBundleBySlug } from '@/lib/repositories/bakery-repo';
import { getSupabaseServerClient } from '@/lib/supabase/server';
import type {
  CoverageType,
  CustomOrder,
  MoistureLevel,
} from '@/types/database';

interface CreateOrderBody {
  bakery_slug: string;
  coverage_type: CoverageType;
  lbs: number;
  tiers?: number[];
  moisture_level?: MoistureLevel;
  requested_portions: number;
  delivery_datetime: string;
  cake_flavor: string;
  filling_flavor: string;
  dedication_text?: string;
  allergies?: string;
  customer_name: string;
  customer_phone: string;
  customer_notes?: string;
  selected_addons?: Array<{ addon_id: string; quantity?: number }>;
  has_reference_image?: boolean;
  reference_image_url?: string | null;
  reference_image_path?: string | null;
  suspected_fondant_image?: boolean;
  mismatch_acknowledged?: boolean;
  intense_color_acknowledged?: boolean;
}

function generateOrderCode(slug: string): string {
  const prefix = slug
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 2)
    .toUpperCase() || 'PK';
  const year = new Date().getFullYear();
  const suffix = randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}-${year}-${suffix}`;
}

/**
 * POST /api/orders
 * Recalcula precios 100% en servidor usando el motor determinista.
 * Nunca confía en totales enviados desde el navegador.
 * Aislamiento multi-tenant estricto por `bakery_id`.
 */
export async function POST(request: Request) {
  let body: CreateOrderBody;
  try {
    body = (await request.json()) as CreateOrderBody;
  } catch {
    return NextResponse.json(
      { error: 'Cuerpo JSON inválido.' },
      { status: 400 }
    );
  }

  const slug = body.bakery_slug?.trim().toLowerCase();
  const customerName = body.customer_name?.trim();
  const customerPhone = body.customer_phone?.trim();
  const cakeFlavor = body.cake_flavor?.trim();
  const fillingFlavor = body.filling_flavor?.trim();

  if (!slug || !customerName || !customerPhone || !cakeFlavor || !fillingFlavor) {
    return NextResponse.json(
      {
        error:
          'Completa nombre, WhatsApp, sabor del bizcocho y relleno antes de enviar.',
      },
      { status: 400 }
    );
  }

  const bundle = await getBakeryBundleBySlug(slug);
  if (!bundle) {
    return NextResponse.json(
      { error: 'Pastelería no encontrada o inactiva.' },
      { status: 404 }
    );
  }

  const rule = bundle.pricingRules.find(
    (r) => r.coverage_type === body.coverage_type
  );
  if (!rule) {
    return NextResponse.json(
      { error: 'Tipo de cobertura no disponible para esta pastelería.' },
      { status: 400 }
    );
  }

  // Resolver extras strictly contra el catálogo del tenant (bakery_id)
  const addonById = new Map(
    bundle.addons
      .filter((a) => a.bakery_id === bundle.bakery.id)
      .map((a) => [a.id, a])
  );

  const validAddons = (body.selected_addons ?? [])
    .map((sel) => {
      const addon = addonById.get(sel.addon_id);
      if (!addon) return null;
      return {
        id: addon.id,
        name: addon.name,
        pricing_type: addon.pricing_type,
        price: Number(addon.price),
        quantity: sel.quantity,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const deliveryIso = new Date(body.delivery_datetime).toISOString();
  const hasReferenceImage = Boolean(
    body.has_reference_image || body.reference_image_url || body.reference_image_path
  );

  const moistureLevel: MoistureLevel =
    body.moisture_level === 'semi_soaked' || body.moisture_level === 'soaked'
      ? body.moisture_level
      : 'dry';

  const parsedTiers = Array.isArray(body.tiers)
    ? body.tiers.map((t) => Number(t))
    : undefined;

  const quote = evaluateOrderQuote(
    {
      coverage: body.coverage_type,
      lbs: Number(body.lbs),
      tiers: parsedTiers,
      moistureLevel,
      requestedPortions: Number(body.requested_portions),
      deliveryDateTime: deliveryIso,
      addons: validAddons,
      hasReferenceImage,
      suspectedFondantImage: Boolean(body.suspected_fondant_image),
      mismatchAcknowledged: Boolean(body.mismatch_acknowledged),
    },
    pricingRuleToQuoteRules(rule)
  );

  // Validación de fecha bloqueada (no bloquea: escala a REVISION_ENCARGADO)
  const deliveryDayKey = deliveryIso.slice(0, 10);
  const warnings = [...quote.warnings];
  if (bundle.bakery.blocked_dates.includes(deliveryDayKey)) {
    warnings.push({
      code: 'INVALID_DELIVERY_DATE',
      severity: 'critical',
      field: 'delivery_datetime',
      message: `La fecha ${deliveryDayKey} figura como cerrada/sin agenda. El encargado revisará si existe excepción.`,
    });
  }

  const finalStatus =
    warnings.length > 0 ? 'REVISION_ENCARGADO' : 'ESPERANDO_ANTICIPO';
  const orderCode = generateOrderCode(bundle.bakery.slug);
  const nowIso = new Date().toISOString();

  const orderDraft: Omit<CustomOrder, 'id' | 'created_at' | 'updated_at'> = {
    bakery_id: bundle.bakery.id,
    order_code: orderCode,
    status: finalStatus,
    version: 1,
    customer_name: customerName,
    customer_phone: customerPhone,
    customer_notes: body.customer_notes?.trim() || null,
    coverage_type: body.coverage_type,
    lbs: quote.effectiveLbs,
    tiers_snapshot: quote.tiersSnapshot,
    moisture_level: quote.moistureLevel,
    requested_portions: Math.floor(Number(body.requested_portions)),
    delivery_datetime: deliveryIso,
    cake_flavor: cakeFlavor,
    filling_flavor: fillingFlavor,
    dedication_text: body.dedication_text?.trim() || null,
    allergies: body.allergies?.trim() || null,
    reference_image_url: body.reference_image_url || null,
    reference_image_path: body.reference_image_path || null,
    suspected_fondant_image: Boolean(body.suspected_fondant_image),
    mismatch_acknowledged: Boolean(body.mismatch_acknowledged),
    intense_color_acknowledged:
      body.coverage_type === 'cream' && Boolean(body.intense_color_acknowledged),
    unit_price_per_lb: Number(rule.price_per_lb),
    base_total: quote.baseTotal,
    addons_snapshot: quote.addonsSnapshot,
    addons_total: quote.addonsTotal,
    applied_rush_fee: quote.appliedRushFee,
    calculated_total: quote.calculatedTotal,
    deposit_percentage: quote.depositPercentage,
    deposit_required: quote.depositRequired,
    deposit_paid_amount: 0,
    payment_receipt_url: null,
    filter_warnings: warnings,
    observation_reason: null,
    manual_override_reason: null,
    confirmed_at: null,
  };

  const supabase = getSupabaseServerClient({ useServiceRole: true });
  if (supabase && bundle.source === 'supabase') {
    const { data: inserted, error: insertError } = await supabase
      .from('custom_orders')
      .insert(orderDraft as never)
      .select('*')
      .single();

    if (insertError || !inserted) {
      console.error('[POST /api/orders] Error insertando pedido:', insertError);
      return NextResponse.json(
        { error: 'No se pudo guardar el pedido en Supabase.' },
        { status: 500 }
      );
    }

    const savedOrder = inserted as CustomOrder;

    // Registrar creación en auditoría inmutable
    await supabase.from('order_audit_logs').insert({
      bakery_id: bundle.bakery.id,
      order_id: savedOrder.id,
      order_version: savedOrder.version,
      actor_user_id: null,
      actor_role: 'customer',
      action: 'ORDER_CREATED',
      previous_status: 'BORRADOR',
      new_status: savedOrder.status,
      reason:
        savedOrder.filter_warnings.length > 0
          ? 'Enviado a revisión automática por advertencias del primer filtro.'
          : 'Cotización válida lista para pago de anticipo.',
      diff_json: {
        calculated_total: savedOrder.calculated_total,
        deposit_required: savedOrder.deposit_required,
        warnings_count: savedOrder.filter_warnings.length,
      },
    } as never);

    return NextResponse.json(
      { order: savedOrder, persisted: true, source: 'supabase' },
      { status: 201 }
    );
  }

  // Modo demo local persistido (sin .env.local configurado)
  const { order: demoOrder } = demoCreateOrder(orderDraft);

  return NextResponse.json(
    { order: demoOrder, persisted: true, source: 'demo' },
    { status: 201 }
  );
}
