import { NextResponse } from 'next/server';
import { demoAppendAuditLog, getDemoStore, saveDemoStore } from '@/lib/demo-store';
import {
  resolveObservedEditableFields,
  type EditableOrderField,
} from '@/lib/order-state-machine';
import { evaluateOrderQuote, pricingRuleToQuoteRules } from '@/lib/quote-engine';
import { getSupabaseServerClient } from '@/lib/supabase/server';
import type {
  BakeryPricingRule,
  CoverageType,
  CustomOrder,
  OrderAuditLog,
} from '@/types/database';

interface CorrectionBody {
  coverage_type?: CoverageType;
  lbs?: number;
  requested_portions?: number;
  delivery_datetime?: string;
  dedication_text?: string;
  allergies?: string;
  mismatch_acknowledged?: boolean;
  suspected_fondant_image?: boolean;
  reference_image_url?: string | null;
  reference_image_path?: string | null;
  customer_comment?: string;
}

/**
 * PATCH /api/orders/[orderCode]/correction
 * Solo permitido cuando el pedido está en `OBSERVADO_CLIENTE`.
 * Modifica ÚNICAMENTE los campos observados, recalcula deterministamente el
 * snapshot financiero si cambió peso/cobertura/fecha y lo devuelve a
 * `REVISION_ENCARGADO` sin obligar a repetir todo el formulario.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ orderCode: string }> }
) {
  const { orderCode } = await context.params;
  const normalizedCode = orderCode.trim().toUpperCase();

  let body: CorrectionBody;
  try {
    body = (await request.json()) as CorrectionBody;
  } catch {
    return NextResponse.json({ error: 'Cuerpo JSON inválido.' }, { status: 400 });
  }

  const supabase = getSupabaseServerClient({ useServiceRole: true });

  async function applyCorrection(
    existing: CustomOrder,
    logs: OrderAuditLog[],
    rules: BakeryPricingRule[]
  ) {
    if (existing.status !== 'OBSERVADO_CLIENTE') {
      return {
        error: 'Este pedido no está en estado OBSERVADO_CLIENTE.',
        status: 409,
      };
    }

    const allowedFields = new Set<EditableOrderField>(
      resolveObservedEditableFields(existing.filter_warnings, logs)
    );

    const nextCoverage =
      allowedFields.has('coverage_type') && body.coverage_type
        ? body.coverage_type
        : existing.coverage_type;
    const nextLbs =
      allowedFields.has('lbs') && typeof body.lbs === 'number' && body.lbs > 0
        ? body.lbs
        : existing.lbs;
    const nextPortions =
      allowedFields.has('requested_portions') &&
      typeof body.requested_portions === 'number' &&
      body.requested_portions > 0
        ? Math.floor(body.requested_portions)
        : existing.requested_portions;
    const nextDeliveryIso =
      allowedFields.has('delivery_datetime') && body.delivery_datetime
        ? new Date(body.delivery_datetime).toISOString()
        : existing.delivery_datetime;
    const nextDedication =
      allowedFields.has('dedication_text') && body.dedication_text !== undefined
        ? body.dedication_text.trim() || null
        : existing.dedication_text;
    const nextAllergies =
      allowedFields.has('allergies') && body.allergies !== undefined
        ? body.allergies.trim() || null
        : existing.allergies;

    const nextRefUrl =
      allowedFields.has('reference_image') && body.reference_image_url !== undefined
        ? body.reference_image_url
        : existing.reference_image_url;
    const nextRefPath =
      allowedFields.has('reference_image') && body.reference_image_path !== undefined
        ? body.reference_image_path
        : existing.reference_image_path;
    const nextSuspected =
      allowedFields.has('reference_image') &&
      typeof body.suspected_fondant_image === 'boolean'
        ? body.suspected_fondant_image
        : existing.suspected_fondant_image;
    const nextAcknowledged =
      allowedFields.has('reference_image') &&
      typeof body.mismatch_acknowledged === 'boolean'
        ? body.mismatch_acknowledged
        : nextCoverage !== 'cream'
          ? true
          : existing.mismatch_acknowledged;

    const activeRule = rules.find((r) => r.coverage_type === nextCoverage);
    if (!activeRule) {
      return { error: 'Regla de precio no encontrada para la cobertura.', status: 400 };
    }

    // Reconstruir extras desde el snapshot original (inmutable)
    const quote = evaluateOrderQuote(
      {
        coverage: nextCoverage,
        lbs: nextLbs,
        requestedPortions: nextPortions,
        deliveryDateTime: nextDeliveryIso,
        addons: existing.addons_snapshot.map((item) => ({
          id: item.addon_id,
          name: item.name,
          pricing_type: item.pricing_type,
          price: item.unit_price,
          quantity: item.quantity,
        })),
        hasReferenceImage: Boolean(nextRefUrl),
        suspectedFondantImage: nextSuspected,
        mismatchAcknowledged: nextAcknowledged,
      },
      pricingRuleToQuoteRules(activeRule)
    );

    const changedFields: Record<string, { before: unknown; after: unknown }> = {};
    if (nextCoverage !== existing.coverage_type) {
      changedFields.coverage_type = { before: existing.coverage_type, after: nextCoverage };
    }
    if (nextLbs !== existing.lbs) {
      changedFields.lbs = { before: existing.lbs, after: nextLbs };
    }
    if (nextPortions !== existing.requested_portions) {
      changedFields.requested_portions = { before: existing.requested_portions, after: nextPortions };
    }
    if (nextDeliveryIso !== existing.delivery_datetime) {
      changedFields.delivery_datetime = { before: existing.delivery_datetime, after: nextDeliveryIso };
    }
    if (nextAcknowledged !== existing.mismatch_acknowledged) {
      changedFields.mismatch_acknowledged = { before: existing.mismatch_acknowledged, after: nextAcknowledged };
    }
    if (nextDedication !== existing.dedication_text) {
      changedFields.dedication_text = { before: existing.dedication_text, after: nextDedication };
    }
    if (nextAllergies !== existing.allergies) {
      changedFields.allergies = { before: existing.allergies, after: nextAllergies };
    }

    const patch = {
      status: 'REVISION_ENCARGADO' as const,
      coverage_type: nextCoverage,
      lbs: nextLbs,
      requested_portions: nextPortions,
      delivery_datetime: nextDeliveryIso,
      dedication_text: nextDedication,
      allergies: nextAllergies,
      reference_image_url: nextRefUrl,
      reference_image_path: nextRefPath,
      suspected_fondant_image: nextSuspected,
      mismatch_acknowledged: nextAcknowledged,
      unit_price_per_lb: Number(activeRule.price_per_lb),
      base_total: quote.baseTotal,
      addons_snapshot: quote.addonsSnapshot,
      addons_total: quote.addonsTotal,
      applied_rush_fee: quote.appliedRushFee,
      calculated_total: quote.calculatedTotal,
      deposit_percentage: quote.depositPercentage,
      deposit_required: quote.depositRequired,
      filter_warnings: quote.warnings,
      observation_reason: null,
      updated_at: new Date().toISOString(),
    };

    return { patch, changedFields, allowedFields: Array.from(allowedFields) };
  }

  if (supabase) {
    const { data: existingData } = await supabase
      .from('custom_orders')
      .select('*')
      .eq('order_code', normalizedCode)
      .maybeSingle();

    if (!existingData) {
      return NextResponse.json({ error: 'Pedido no encontrado.' }, { status: 404 });
    }
    const existing = existingData as CustomOrder;

    const [logsRes, rulesRes] = await Promise.all([
      supabase
        .from('order_audit_logs')
        .select('*')
        .eq('bakery_id', existing.bakery_id)
        .eq('order_id', existing.id),
      supabase
        .from('bakery_pricing_rules')
        .select('*')
        .eq('bakery_id', existing.bakery_id)
        .eq('is_active', true),
    ]);

    const outcome = await applyCorrection(
      existing,
      (logsRes.data ?? []) as OrderAuditLog[],
      (rulesRes.data ?? []) as BakeryPricingRule[]
    );
    if ('error' in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }

    const { data: updatedData, error: updateError } = await supabase
      .from('custom_orders')
      .update(outcome.patch as never)
      .eq('id', existing.id)
      .eq('bakery_id', existing.bakery_id)
      .select('*')
      .single();

    if (updateError || !updatedData) {
      return NextResponse.json(
        { error: 'No se pudo guardar la corrección.' },
        { status: 500 }
      );
    }

    const updated = updatedData as CustomOrder;
    await supabase.from('order_audit_logs').insert({
      bakery_id: updated.bakery_id,
      order_id: updated.id,
      order_version: updated.version,
      actor_user_id: null,
      actor_role: 'customer',
      action: 'CUSTOMER_CORRECTION_SUBMITTED',
      previous_status: 'OBSERVADO_CLIENTE',
      new_status: 'REVISION_ENCARGADO',
      reason:
        body.customer_comment?.trim() ||
        'Cliente corrigió los campos observados y devolvió el pedido a revisión.',
      diff_json: {
        allowed_fields: outcome.allowedFields,
        changed: outcome.changedFields,
      },
    } as never);

    return NextResponse.json({ order: updated, source: 'supabase' });
  }

  // Modo demo local
  const store = getDemoStore();
  const order = store.orders.find(
    (o) => o.order_code.toUpperCase() === normalizedCode
  );
  if (!order) {
    return NextResponse.json({ error: 'Pedido no encontrado.' }, { status: 404 });
  }

  const logs = store.auditLogs.filter(
    (l) => l.bakery_id === order.bakery_id && l.order_id === order.id
  );
  const rules = store.pricingRules.filter(
    (r) => r.bakery_id === order.bakery_id && r.is_active
  );

  const outcome = await applyCorrection(order, logs, rules);
  if ('error' in outcome) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  }

  Object.assign(order, outcome.patch);
  saveDemoStore(store);

  demoAppendAuditLog({
    bakery_id: order.bakery_id,
    order_id: order.id,
    order_version: order.version,
    actor_user_id: null,
    actor_role: 'customer',
    action: 'CUSTOMER_CORRECTION_SUBMITTED',
    previous_status: 'OBSERVADO_CLIENTE',
    new_status: 'REVISION_ENCARGADO',
    reason:
      body.customer_comment?.trim() ||
      'Cliente corrigió los campos observados y devolvió el pedido a revisión.',
    diff_json: {
      allowed_fields: outcome.allowedFields,
      changed: outcome.changedFields,
    },
  });

  return NextResponse.json({ order, source: 'demo' });
}
