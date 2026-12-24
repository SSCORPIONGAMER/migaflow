import { NextResponse } from 'next/server';
import { demoAppendAuditLog, getDemoStore, saveDemoStore } from '@/lib/demo-store';
import { resolveStaffSession } from '@/lib/supabase/auth';
import { getSupabaseServerClient } from '@/lib/supabase/server';
import {
  canAccessKitchen,
  KITCHEN_STEP_LABELS,
  toKitchenOrderDTO,
  validateKitchenTransition,
} from '@/lib/taller';
import type { CustomOrder, OrderStatus } from '@/types/database';

/**
 * POST /api/taller/orders/[orderId]/advance
 * Avanza un pedido de 1 toque en cocina:
 *   CONFIRMADO_AGENDA -> EN_HORNO -> DECORANDO -> LISTO_PARA_ENTREGA
 * Registra la acción en `order_audit_logs` y devuelve el DTO sanitizado.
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
  if (!canAccessKitchen(session.role)) {
    return NextResponse.json(
      { error: 'Sin permisos para operar /taller.' },
      { status: 403 }
    );
  }

  const { orderId } = await context.params;
  let body: { target_status?: OrderStatus };
  try {
    body = (await request.json()) as { target_status?: OrderStatus };
  } catch {
    return NextResponse.json({ error: 'Cuerpo JSON inválido.' }, { status: 400 });
  }

  if (!body.target_status) {
    return NextResponse.json(
      { error: 'Debes indicar target_status.' },
      { status: 400 }
    );
  }

  if (session.source === 'supabase') {
    const supabase = getSupabaseServerClient({ useServiceRole: true })!;
    const { data: existingData, error: readErr } = await supabase
      .from('custom_orders')
      .select(
        'id, bakery_id, order_code, status, version, customer_name, coverage_type, lbs, tiers_snapshot, moisture_level, requested_portions, delivery_datetime, cake_flavor, filling_flavor, dedication_text, allergies, customer_notes, addons_snapshot, reference_image_url, suspected_fondant_image, mismatch_acknowledged, intense_color_acknowledged'
      )
      .eq('id', orderId)
      .eq('bakery_id', session.bakeryId)
      .maybeSingle();

    if (readErr || !existingData) {
      return NextResponse.json({ error: 'Pedido no encontrado.' }, { status: 404 });
    }

    const existing = existingData as unknown as CustomOrder;
    const check = validateKitchenTransition(existing.status, body.target_status);
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 409 });
    }

    const { data: updatedData, error: updateErr } = await supabase
      .from('custom_orders')
      .update({
        status: check.nextStatus,
        updated_at: new Date().toISOString(),
      } as never)
      .eq('id', existing.id)
      .eq('bakery_id', session.bakeryId)
      .select(
        'id, bakery_id, order_code, status, version, customer_name, coverage_type, lbs, tiers_snapshot, moisture_level, requested_portions, delivery_datetime, cake_flavor, filling_flavor, dedication_text, allergies, customer_notes, addons_snapshot, reference_image_url, suspected_fondant_image, mismatch_acknowledged, intense_color_acknowledged'
      )
      .single();

    if (updateErr || !updatedData) {
      return NextResponse.json(
        { error: 'No se pudo actualizar el estado en taller.' },
        { status: 500 }
      );
    }

    const updated = updatedData as unknown as CustomOrder;
    await supabase.from('order_audit_logs').insert({
      bakery_id: session.bakeryId,
      order_id: updated.id,
      order_version: updated.version,
      actor_user_id: session.userId,
      actor_role: session.role,
      action: 'KITCHEN_STATUS_ADVANCED',
      previous_status: existing.status,
      new_status: check.nextStatus,
      reason: `Taller (${session.fullName}): movido a ${KITCHEN_STEP_LABELS[check.nextStatus]}.`,
      diff_json: null,
    } as never);

    return NextResponse.json({
      order: toKitchenOrderDTO(updated),
      source: 'supabase',
    });
  }

  // Modo demo local
  const store = getDemoStore();
  const order = store.orders.find(
    (o) => o.id === orderId && o.bakery_id === session.bakeryId
  );
  if (!order) {
    return NextResponse.json({ error: 'Pedido no encontrado.' }, { status: 404 });
  }

  const check = validateKitchenTransition(order.status, body.target_status);
  if (!check.ok) {
    return NextResponse.json({ error: check.error }, { status: 409 });
  }

  const prevStatus = order.status;
  order.status = check.nextStatus;
  order.updated_at = new Date().toISOString();
  saveDemoStore(store);

  const auditLog = demoAppendAuditLog({
    bakery_id: session.bakeryId,
    order_id: order.id,
    order_version: order.version,
    actor_user_id: session.userId,
    actor_role: session.role,
    action: 'KITCHEN_STATUS_ADVANCED',
    previous_status: prevStatus,
    new_status: check.nextStatus,
    reason: `Taller (${session.fullName}): movido a ${KITCHEN_STEP_LABELS[check.nextStatus]}.`,
    diff_json: null,
  });

  return NextResponse.json({
    order: toKitchenOrderDTO(order),
    auditLog,
    source: 'demo',
  });
}
