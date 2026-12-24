import { NextResponse } from 'next/server';
import { demoAppendAuditLog, getDemoStore, saveDemoStore } from '@/lib/demo-store';
import {
  canManageOrders,
  isPostConfirmationStatus,
  validateManualOverrideReason,
  validatePaymentApproval,
  type EditableOrderField,
} from '@/lib/order-state-machine';
import { evaluateOrderQuote, pricingRuleToQuoteRules } from '@/lib/quote-engine';
import { resolveStaffSession } from '@/lib/supabase/auth';
import { getSupabaseServerClient } from '@/lib/supabase/server';
import type {
  Bakery,
  BakeryPricingRule,
  CoverageType,
  CustomOrder,
  OrderStatus,
} from '@/types/database';

type AdminActionType =
  | 'APPROVE_REVIEW'
  | 'MARK_OBSERVED'
  | 'MANUAL_OVERRIDE'
  | 'APPROVE_PAYMENT'
  | 'REJECT_PAYMENT'
  | 'ARCHIVE_NO_CAPACITY'
  | 'UPDATE_ORDER_DETAILS'
  | 'MARK_DELIVERED';

interface ActionBody {
  action: AdminActionType;
  reason?: string;
  observed_fields?: EditableOrderField[];
  deposit_paid_amount?: number;
  // Para edición post-confirmación (incrementa version + audita)
  updates?: {
    coverage_type?: CoverageType;
    lbs?: number;
    requested_portions?: number;
    delivery_datetime?: string;
    dedication_text?: string;
    allergies?: string;
    reference_image_url?: string | null;
    reference_image_path?: string | null;
  };
}

/**
 * POST /api/admin/orders/[orderId]/action
 * Ejecuta transiciones controladas y aisladas por `session.bakeryId`.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ orderId: string }> }
) {
  const auth = await resolveStaffSession(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  if (!canManageOrders(session.role)) {
    return NextResponse.json(
      { error: 'No tienes permisos para gestionar pedidos desde /admin.' },
      { status: 403 }
    );
  }

  const { orderId } = await context.params;
  let body: ActionBody;
  try {
    body = (await request.json()) as ActionBody;
  } catch {
    return NextResponse.json({ error: 'Cuerpo JSON inválido.' }, { status: 400 });
  }

  function computeMutation(params: {
    order: CustomOrder;
    allOrders: CustomOrder[];
    bakery: Bakery;
    rules: BakeryPricingRule[];
  }):
    | {
        ok: true;
        patch: Partial<CustomOrder>;
        auditAction: string;
        previousStatus: OrderStatus;
        newStatus: OrderStatus;
        auditReason: string | null;
        diffJson: Record<string, unknown> | null;
      }
    | { ok: false; status: number; error: string } {
    const { order, allOrders, bakery, rules } = params;
    const nowIso = new Date().toISOString();
    const prev = order.status;

    switch (body.action) {
      case 'APPROVE_REVIEW': {
        return {
          ok: true,
          patch: {
            status: 'ESPERANDO_ANTICIPO',
            observation_reason: null,
            updated_at: nowIso,
          },
          auditAction: 'REVIEW_APPROVED',
          previousStatus: prev,
          newStatus: 'ESPERANDO_ANTICIPO',
          auditReason:
            body.reason?.trim() || 'Revisión aprobada; habilitado para carga de anticipo.',
          diffJson: null,
        };
      }

      case 'MARK_OBSERVED': {
        const reason = (body.reason ?? '').trim();
        if (reason.length < 5) {
          return {
            ok: false,
            status: 400,
            error: 'Indica el motivo claro de la observación para el cliente.',
          };
        }
        const observedFields =
          body.observed_fields && body.observed_fields.length > 0
            ? body.observed_fields
            : (['coverage_type', 'reference_image'] as EditableOrderField[]);

        return {
          ok: true,
          patch: {
            status: 'OBSERVADO_CLIENTE',
            observation_reason: reason,
            updated_at: nowIso,
          },
          auditAction: 'MARKED_OBSERVED',
          previousStatus: prev,
          newStatus: 'OBSERVADO_CLIENTE',
          auditReason: reason,
          diffJson: { observed_fields: observedFields },
        };
      }

      case 'MANUAL_OVERRIDE': {
        const check = validateManualOverrideReason(body.reason);
        if (!check.ok) {
          return { ok: false, status: 400, error: check.error! };
        }
        const reason = body.reason!.trim();
        return {
          ok: true,
          patch: {
            status: 'ESCALADO_MANUAL',
            manual_override_reason: reason,
            updated_at: nowIso,
          },
          auditAction: 'MANUAL_OVERRIDE',
          previousStatus: prev,
          newStatus: 'ESCALADO_MANUAL',
          auditReason: reason,
          diffJson: {
            warnings_overridden: order.filter_warnings.map((w) => w.code),
          },
        };
      }

      case 'APPROVE_PAYMENT': {
        const amountPaid = Number(
          body.deposit_paid_amount ?? order.deposit_required
        );
        const validation = validatePaymentApproval({
          order,
          orders: allOrders,
          dailyCapacity: bakery.daily_capacity,
          blockedDates: bakery.blocked_dates,
          amountPaid,
        });
        if (!validation.ok) {
          return { ok: false, status: 409, error: validation.error! };
        }
        return {
          ok: true,
          patch: {
            status: 'CONFIRMADO_AGENDA',
            deposit_paid_amount: amountPaid,
            confirmed_at: nowIso,
            updated_at: nowIso,
          },
          auditAction: 'PAYMENT_APPROVED_CONFIRMED',
          previousStatus: prev,
          newStatus: 'CONFIRMADO_AGENDA',
          auditReason:
            body.reason?.trim() ||
            `Anticipo aprobado (${amountPaid} ${bakery.currency}). 1 cupo descontado para ${validation.dayKey}.`,
          diffJson: {
            deposit_paid_amount: amountPaid,
            day_key: validation.dayKey,
            remaining_capacity_after: validation.remainingAfter,
          },
        };
      }

      case 'REJECT_PAYMENT': {
        const reason = (body.reason ?? '').trim();
        if (reason.length < 5) {
          return {
            ok: false,
            status: 400,
            error: 'Indica el motivo del rechazo del comprobante.',
          };
        }
        return {
          ok: true,
          patch: {
            status: 'ESPERANDO_ANTICIPO',
            updated_at: nowIso,
          },
          auditAction: 'PAYMENT_REJECTED',
          previousStatus: prev,
          newStatus: 'ESPERANDO_ANTICIPO',
          auditReason: reason,
          diffJson: null,
        };
      }

      case 'ARCHIVE_NO_CAPACITY': {
        return {
          ok: true,
          patch: {
            status: 'ARCHIVADO_SIN_CUPO',
            updated_at: nowIso,
          },
          auditAction: 'ARCHIVED_NO_CAPACITY',
          previousStatus: prev,
          newStatus: 'ARCHIVADO_SIN_CUPO',
          auditReason:
            body.reason?.trim() || 'Fecha sin cupo disponible en agenda.',
          diffJson: null,
        };
      }

      case 'UPDATE_ORDER_DETAILS': {
        const u = body.updates ?? {};
        const nextCoverage = u.coverage_type ?? order.coverage_type;
        const nextLbs = u.lbs && u.lbs > 0 ? u.lbs : order.lbs;
        const nextPortions =
          u.requested_portions && u.requested_portions > 0
            ? Math.floor(u.requested_portions)
            : order.requested_portions;
        const nextDelivery = u.delivery_datetime
          ? new Date(u.delivery_datetime).toISOString()
          : order.delivery_datetime;
        const nextDedication =
          u.dedication_text !== undefined
            ? u.dedication_text.trim() || null
            : order.dedication_text;
        const nextAllergies =
          u.allergies !== undefined
            ? u.allergies.trim() || null
            : order.allergies;
        const referenceImageUpdated =
          u.reference_image_url !== undefined &&
          u.reference_image_url !== order.reference_image_url;
        const nextRefUrl =
          u.reference_image_url !== undefined
            ? u.reference_image_url
            : order.reference_image_url;
        const nextRefPath =
          u.reference_image_path !== undefined
            ? u.reference_image_path
            : referenceImageUpdated
              ? null
              : order.reference_image_path;

        const rule = rules.find((r) => r.coverage_type === nextCoverage);
        if (!rule) {
          return {
            ok: false,
            status: 400,
            error: 'No hay regla de precio para esa cobertura.',
          };
        }

        const quote = evaluateOrderQuote(
          {
            coverage: nextCoverage,
            lbs: nextLbs,
            moistureLevel: order.moisture_level ?? 'dry',
            requestedPortions: nextPortions,
            deliveryDateTime: nextDelivery,
            addons: order.addons_snapshot.map((item) => ({
              id: item.addon_id,
              name: item.name,
              pricing_type: item.pricing_type,
              price: item.unit_price,
              quantity: item.quantity,
            })),
            hasReferenceImage: Boolean(nextRefUrl),
            suspectedFondantImage: order.suspected_fondant_image,
            mismatchAcknowledged: order.mismatch_acknowledged,
          },
          pricingRuleToQuoteRules(rule)
        );

        const bumpVersion = isPostConfirmationStatus(order.status);
        const nextVersion = bumpVersion ? order.version + 1 : order.version;

        return {
          ok: true,
          patch: {
            version: nextVersion,
            coverage_type: nextCoverage,
            lbs: nextLbs,
            requested_portions: nextPortions,
            delivery_datetime: nextDelivery,
            dedication_text: nextDedication,
            allergies: nextAllergies,
            reference_image_url: nextRefUrl,
            reference_image_path: nextRefPath,
            unit_price_per_lb: Number(rule.price_per_lb),
            base_total: quote.baseTotal,
            addons_snapshot: quote.addonsSnapshot,
            addons_total: quote.addonsTotal,
            applied_rush_fee: quote.appliedRushFee,
            calculated_total: quote.calculatedTotal,
            deposit_percentage: quote.depositPercentage,
            deposit_required: quote.depositRequired,
            updated_at: nowIso,
          },
          auditAction: bumpVersion
            ? 'ORDER_MODIFIED_POST_CONFIRM'
            : 'ORDER_MODIFIED_ADMIN',
          previousStatus: prev,
          newStatus: prev,
          auditReason:
            body.reason?.trim() ||
            (referenceImageUpdated
              ? 'Foto de referencia actualizada desde /admin.'
              : 'Ajuste de pedido realizado desde /admin.'),
          diffJson: {
            version_before: order.version,
            version_after: nextVersion,
            total_before: order.calculated_total,
            total_after: quote.calculatedTotal,
            reference_image_updated: referenceImageUpdated,
            changes: {
              coverage_type: nextCoverage,
              lbs: nextLbs,
              requested_portions: nextPortions,
              delivery_datetime: nextDelivery,
              dedication_text: nextDedication,
              allergies: nextAllergies,
            },
          },
        };
      }

      case 'MARK_DELIVERED': {
        return {
          ok: true,
          patch: {
            status: 'ENTREGADO',
            updated_at: nowIso,
          },
          auditAction: 'ORDER_DELIVERED',
          previousStatus: prev,
          newStatus: 'ENTREGADO',
          auditReason: body.reason?.trim() || 'Pedido entregado al cliente.',
          diffJson: null,
        };
      }

      default:
        return { ok: false, status: 400, error: 'Acción no reconocida.' };
    }
  }

  if (session.source === 'supabase') {
    const supabase = getSupabaseServerClient({ useServiceRole: true })!;
    const [orderRes, allOrdersRes, bakeryRes, rulesRes] = await Promise.all([
      supabase
        .from('custom_orders')
        .select('*')
        .eq('id', orderId)
        .eq('bakery_id', session.bakeryId)
        .maybeSingle(),
      supabase
        .from('custom_orders')
        .select('id, bakery_id, status, delivery_datetime')
        .eq('bakery_id', session.bakeryId),
      supabase.from('bakeries').select('*').eq('id', session.bakeryId).single(),
      supabase
        .from('bakery_pricing_rules')
        .select('*')
        .eq('bakery_id', session.bakeryId)
        .eq('is_active', true),
    ]);

    if (!orderRes.data) {
      return NextResponse.json({ error: 'Pedido no encontrado.' }, { status: 404 });
    }
    if (!bakeryRes.data) {
      return NextResponse.json({ error: 'Pastelería no encontrada.' }, { status: 404 });
    }
    const order = orderRes.data as CustomOrder;
    const mutation = computeMutation({
      order,
      allOrders: (allOrdersRes.data ?? []) as CustomOrder[],
      bakery: bakeryRes.data as Bakery,
      rules: (rulesRes.data ?? []) as BakeryPricingRule[],
    });
    if (!mutation.ok) {
      return NextResponse.json({ error: mutation.error }, { status: mutation.status });
    }

    const { data: updatedData, error: updateError } = await supabase
      .from('custom_orders')
      .update(mutation.patch as never)
      .eq('id', order.id)
      .eq('bakery_id', session.bakeryId)
      .select('*')
      .single();

    if (updateError || !updatedData) {
      return NextResponse.json(
        { error: 'No se pudo actualizar el pedido.' },
        { status: 500 }
      );
    }

    const updated = updatedData as CustomOrder;
    await supabase.from('order_audit_logs').insert({
      bakery_id: session.bakeryId,
      order_id: updated.id,
      order_version: updated.version,
      actor_user_id: session.userId,
      actor_role: session.role,
      action: mutation.auditAction,
      previous_status: mutation.previousStatus,
      new_status: mutation.newStatus,
      reason: mutation.auditReason,
      diff_json: mutation.diffJson,
    } as never);

    return NextResponse.json({ order: updated, source: 'supabase' });
  }

  // Modo demo local
  const store = getDemoStore();
  const order = store.orders.find(
    (o) => o.id === orderId && o.bakery_id === session.bakeryId
  );
  if (!order) {
    return NextResponse.json({ error: 'Pedido no encontrado.' }, { status: 404 });
  }
  const bakery = store.bakeries.find((b) => b.id === session.bakeryId)!;
  const rules = store.pricingRules.filter(
    (r) => r.bakery_id === session.bakeryId && r.is_active
  );
  const allOrders = store.orders.filter((o) => o.bakery_id === session.bakeryId);

  const mutation = computeMutation({ order, allOrders, bakery, rules });
  if (!mutation.ok) {
    return NextResponse.json({ error: mutation.error }, { status: mutation.status });
  }

  Object.assign(order, mutation.patch);
  saveDemoStore(store);

  const auditLog = demoAppendAuditLog({
    bakery_id: session.bakeryId,
    order_id: order.id,
    order_version: order.version,
    actor_user_id: session.userId,
    actor_role: session.role,
    action: mutation.auditAction,
    previous_status: mutation.previousStatus,
    new_status: mutation.newStatus,
    reason: mutation.auditReason,
    diff_json: mutation.diffJson,
  });

  return NextResponse.json({ order, auditLog, source: 'demo' });
}
