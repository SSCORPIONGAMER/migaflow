import { NextResponse } from 'next/server';
import { getDemoStore } from '@/lib/demo-store';
import { resolveStaffSession } from '@/lib/supabase/auth';
import { getSupabaseServerClient } from '@/lib/supabase/server';
import {
  buildKitchenQueue,
  canAccessKitchen,
  resolveValidTimeZone,
} from '@/lib/taller';
import {
  PRODUCTION_STATUSES,
  type Bakery,
  type CustomOrder,
} from '@/types/database';

/**
 * GET /api/taller/orders
 * Endpoint exclusivo de producción.
 * - Multi-tenant estricto por `session.bakeryId`.
 * - Solo devuelve pedidos en `PRODUCTION_STATUSES`.
 * - NUNCA envía precios, totales, abonos, comprobantes ni teléfonos de clientes.
 */
export async function GET(request: Request) {
  const auth = await resolveStaffSession(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { session } = auth;
  if (!canAccessKitchen(session.role)) {
    return NextResponse.json(
      { error: 'Sin permisos para acceder a /taller.' },
      { status: 403 }
    );
  }

  const reqUrl = new URL(request.url);
  const timeZone = resolveValidTimeZone(reqUrl.searchParams.get('tz'));

  if (session.source === 'supabase') {
    const supabase = getSupabaseServerClient({ useServiceRole: true })!;
    const [bakeryRes, ordersRes, photoLogsRes] = await Promise.all([
      supabase
        .from('bakeries')
        .select('id, name, slug, locale')
        .eq('id', session.bakeryId)
        .single(),
      supabase
        .from('custom_orders')
        .select(
          'id, bakery_id, order_code, status, version, customer_name, coverage_type, lbs, tiers_snapshot, moisture_level, requested_portions, delivery_datetime, cake_flavor, filling_flavor, dedication_text, allergies, customer_notes, addons_snapshot, reference_image_url, suspected_fondant_image, mismatch_acknowledged, intense_color_acknowledged'
        )
        .eq('bakery_id', session.bakeryId)
        .in('status', [...PRODUCTION_STATUSES])
        .order('delivery_datetime', { ascending: true }),
      supabase
        .from('order_audit_logs')
        .select('order_id, diff_json')
        .eq('bakery_id', session.bakeryId)
        .eq('action', 'ORDER_MODIFIED_POST_CONFIRM'),
    ]);

    if (bakeryRes.error || !bakeryRes.data) {
      return NextResponse.json(
        { error: 'No se pudo cargar la pastelería.' },
        { status: 500 }
      );
    }

    const photoUpdatedIds = new Set<string>();
    for (const row of photoLogsRes.data ?? []) {
      const log = row as { order_id: string; diff_json: Record<string, unknown> | null };
      if (log.diff_json?.reference_image_updated === true) {
        photoUpdatedIds.add(log.order_id);
      }
    }

    const bakery = bakeryRes.data as Pick<Bakery, 'id' | 'name' | 'slug' | 'locale'>;
    const queue = buildKitchenQueue(
      (ordersRes.data ?? []) as unknown as CustomOrder[],
      session.bakeryId,
      new Date(),
      photoUpdatedIds,
      timeZone
    );

    return NextResponse.json({
      source: 'supabase',
      timeZone,
      session: {
        role: session.role,
        fullName: session.fullName,
      },
      bakery: {
        id: bakery.id,
        name: bakery.name,
        slug: bakery.slug,
        locale: bakery.locale,
      },
      orders: queue,
    });
  }

  // Modo demo local
  const store = getDemoStore();
  const bakery = store.bakeries.find((b) => b.id === session.bakeryId);
  if (!bakery) {
    return NextResponse.json(
      { error: 'Pastelería no encontrada.' },
      { status: 404 }
    );
  }

  const photoUpdatedIds = new Set<string>();
  for (const log of store.auditLogs) {
    if (
      log.bakery_id === session.bakeryId &&
      log.action === 'ORDER_MODIFIED_POST_CONFIRM' &&
      log.diff_json?.reference_image_updated === true
    ) {
      photoUpdatedIds.add(log.order_id);
    }
  }

  const queue = buildKitchenQueue(
    store.orders,
    session.bakeryId,
    new Date(),
    photoUpdatedIds,
    timeZone
  );

  return NextResponse.json({
    source: 'demo',
    timeZone,
    session: {
      role: session.role,
      fullName: session.fullName,
    },
    bakery: {
      id: bakery.id,
      name: bakery.name,
      slug: bakery.slug,
      locale: bakery.locale,
    },
    orders: queue,
  });
}
