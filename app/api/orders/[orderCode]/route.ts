import { NextResponse } from 'next/server';
import { getDemoStore } from '@/lib/demo-store';
import { resolveObservedEditableFields } from '@/lib/order-state-machine';
import { getSupabaseServerClient } from '@/lib/supabase/server';
import type { Bakery, CustomOrder, OrderAuditLog } from '@/types/database';

/**
 * GET /api/orders/[orderCode]
 * Consulta pública de seguimiento para `/p/[order_code]`.
 * No expone datos de otras pastelerías ni pedidos ajenos.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ orderCode: string }> }
) {
  const { orderCode } = await context.params;
  const normalizedCode = orderCode.trim().toUpperCase();

  if (!normalizedCode) {
    return NextResponse.json({ error: 'Código inválido.' }, { status: 400 });
  }

  const supabase = getSupabaseServerClient({ useServiceRole: true });
  if (supabase) {
    const { data: orderData, error: orderError } = await supabase
      .from('custom_orders')
      .select('*')
      .eq('order_code', normalizedCode)
      .maybeSingle();

    if (orderError) {
      return NextResponse.json(
        { error: 'Error consultando el pedido.' },
        { status: 500 }
      );
    }

    if (orderData) {
      const order = orderData as CustomOrder;
      const [bakeryRes, logsRes] = await Promise.all([
        supabase
          .from('bakeries')
          .select('id, slug, name, whatsapp_phone, currency, locale, deposit_percentage, daily_capacity, min_lead_hours, blocked_dates, logo_url, primary_color, is_active, created_at, updated_at')
          .eq('id', order.bakery_id)
          .single(),
        supabase
          .from('order_audit_logs')
          .select('id, bakery_id, order_id, order_version, actor_user_id, actor_role, action, previous_status, new_status, reason, diff_json, created_at')
          .eq('bakery_id', order.bakery_id)
          .eq('order_id', order.id)
          .order('created_at', { ascending: false }),
      ]);

      const bakery = bakeryRes.data as Bakery | null;
      const logs = (logsRes.data ?? []) as OrderAuditLog[];
      const observedEditableFields =
        order.status === 'OBSERVADO_CLIENTE'
          ? resolveObservedEditableFields(order.filter_warnings, logs)
          : [];

      return NextResponse.json({
        order,
        bakery,
        auditLogs: logs,
        observedEditableFields,
        source: 'supabase',
      });
    }

    return NextResponse.json({ error: 'Pedido no encontrado.' }, { status: 404 });
  }

  // Modo demo local persistido
  const store = getDemoStore();
  const order = store.orders.find(
    (o) => o.order_code.toUpperCase() === normalizedCode
  );
  if (!order) {
    return NextResponse.json({ error: 'Pedido no encontrado.' }, { status: 404 });
  }
  const bakery = store.bakeries.find((b) => b.id === order.bakery_id) ?? null;
  const logs = store.auditLogs
    .filter((l) => l.bakery_id === order.bakery_id && l.order_id === order.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const observedEditableFields =
    order.status === 'OBSERVADO_CLIENTE'
      ? resolveObservedEditableFields(order.filter_warnings, logs)
      : [];

  return NextResponse.json({
    order,
    bakery,
    auditLogs: logs,
    observedEditableFields,
    source: 'demo',
  });
}
