import { NextResponse } from 'next/server';
import { demoAppendAuditLog, getDemoStore, saveDemoStore } from '@/lib/demo-store';
import { getSupabaseServerClient } from '@/lib/supabase/server';
import type { CustomOrder } from '@/types/database';

interface ReceiptBody {
  payment_receipt_url: string;
  reported_amount?: number;
}

/**
 * POST /api/orders/[orderCode]/receipt
 * El cliente carga el comprobante de anticipo desde `/p/[order_code]`.
 * Pasa de `ESPERANDO_ANTICIPO` a `VALIDANDO_PAGO`.
 * NO descuenta cupo diario (solo ocurre cuando /admin aprueba -> CONFIRMADO_AGENDA).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ orderCode: string }> }
) {
  const { orderCode } = await context.params;
  const normalizedCode = orderCode.trim().toUpperCase();

  let body: ReceiptBody;
  try {
    body = (await request.json()) as ReceiptBody;
  } catch {
    return NextResponse.json({ error: 'Cuerpo JSON inválido.' }, { status: 400 });
  }

  const receiptUrl = (body.payment_receipt_url ?? '').trim();
  if (!receiptUrl) {
    return NextResponse.json(
      { error: 'Debes adjuntar una imagen del comprobante de anticipo.' },
      { status: 400 }
    );
  }

  const supabase = getSupabaseServerClient({ useServiceRole: true });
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
    if (
      existing.status !== 'ESPERANDO_ANTICIPO' &&
      existing.status !== 'VALIDANDO_PAGO'
    ) {
      return NextResponse.json(
        { error: 'Este pedido no admite carga de comprobante en su estado actual.' },
        { status: 409 }
      );
    }

    const { data: updatedData, error: updateError } = await supabase
      .from('custom_orders')
      .update({
        payment_receipt_url: receiptUrl,
        status: 'VALIDANDO_PAGO',
        updated_at: new Date().toISOString(),
      } as never)
      .eq('id', existing.id)
      .eq('bakery_id', existing.bakery_id)
      .select('*')
      .single();

    if (updateError || !updatedData) {
      return NextResponse.json(
        { error: 'No se pudo registrar el comprobante.' },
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
      action: 'RECEIPT_UPLOADED',
      previous_status: existing.status,
      new_status: 'VALIDANDO_PAGO',
      reason: 'Cliente cargó comprobante de anticipo desde el enlace público.',
      diff_json: {
        reported_amount: body.reported_amount ?? updated.deposit_required,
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
  if (
    order.status !== 'ESPERANDO_ANTICIPO' &&
    order.status !== 'VALIDANDO_PAGO'
  ) {
    return NextResponse.json(
      { error: 'Este pedido no admite carga de comprobante en su estado actual.' },
      { status: 409 }
    );
  }

  const prevStatus = order.status;
  order.payment_receipt_url = receiptUrl;
  order.status = 'VALIDANDO_PAGO';
  order.updated_at = new Date().toISOString();
  saveDemoStore(store);

  demoAppendAuditLog({
    bakery_id: order.bakery_id,
    order_id: order.id,
    order_version: order.version,
    actor_user_id: null,
    actor_role: 'customer',
    action: 'RECEIPT_UPLOADED',
    previous_status: prevStatus,
    new_status: 'VALIDANDO_PAGO',
    reason: 'Cliente cargó comprobante de anticipo desde el enlace público.',
    diff_json: {
      reported_amount: body.reported_amount ?? order.deposit_required,
    },
  });

  return NextResponse.json({ order, source: 'demo' });
}
