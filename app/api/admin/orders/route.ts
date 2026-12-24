import { NextResponse } from 'next/server';
import { getDemoStore } from '@/lib/demo-store';
import {
  canManageOrders,
  countDailyCapacityUsage,
  toDayKey,
} from '@/lib/order-state-machine';
import { resolveStaffSession } from '@/lib/supabase/auth';
import { getSupabaseServerClient } from '@/lib/supabase/server';
import type {
  Bakery,
  BakeryPricingRule,
  CustomOrder,
  OrderAuditLog,
} from '@/types/database';

/**
 * GET /api/admin/orders
 * Bandeja multi-tenant estricta para `/admin` (`owner` / `advisor`).
 */
export async function GET(request: Request) {
  const auth = await resolveStaffSession(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { session } = auth;
  if (!canManageOrders(session.role)) {
    return NextResponse.json(
      {
        error:
          'Tu rol de taller (baker) solo tiene acceso a /taller. Pide permisos de encargado o asesor.',
      },
      { status: 403 }
    );
  }

  function buildCapacityMap(bakery: Bakery, orders: CustomOrder[]) {
    const days = new Set<string>();
    const today = new Date();
    for (let i = 0; i < 14; i += 1) {
      const d = new Date(today);
      d.setUTCDate(today.getUTCDate() + i);
      days.add(d.toISOString().slice(0, 10));
    }
    for (const order of orders) {
      days.add(toDayKey(order.delivery_datetime));
    }
    for (const blocked of bakery.blocked_dates) {
      days.add(blocked);
    }

    return Array.from(days)
      .sort()
      .map((dayKey) => {
        const used = countDailyCapacityUsage(orders, bakery.id, dayKey);
        const isBlocked = bakery.blocked_dates.includes(dayKey);
        return {
          dayKey,
          used,
          capacity: bakery.daily_capacity,
          remaining: Math.max(0, bakery.daily_capacity - used),
          isBlocked,
        };
      });
  }

  if (session.source === 'supabase') {
    const supabase = getSupabaseServerClient({ useServiceRole: true })!;
    const [bakeryRes, rulesRes, ordersRes, logsRes] = await Promise.all([
      supabase
        .from('bakeries')
        .select('*')
        .eq('id', session.bakeryId)
        .single(),
      supabase
        .from('bakery_pricing_rules')
        .select('*')
        .eq('bakery_id', session.bakeryId)
        .eq('is_active', true),
      supabase
        .from('custom_orders')
        .select('*')
        .eq('bakery_id', session.bakeryId)
        .order('created_at', { ascending: false }),
      supabase
        .from('order_audit_logs')
        .select('*')
        .eq('bakery_id', session.bakeryId)
        .order('created_at', { ascending: false })
        .limit(300),
    ]);

    if (bakeryRes.error || !bakeryRes.data) {
      return NextResponse.json(
        { error: 'No se pudo cargar la configuración de la pastelería.' },
        { status: 500 }
      );
    }

    const bakery = bakeryRes.data as Bakery;
    const orders = (ordersRes.data ?? []) as CustomOrder[];
    return NextResponse.json({
      source: 'supabase',
      session,
      bakery,
      pricingRules: (rulesRes.data ?? []) as BakeryPricingRule[],
      orders,
      auditLogs: (logsRes.data ?? []) as OrderAuditLog[],
      capacityDays: buildCapacityMap(bakery, orders),
    });
  }

  // Modo demo local persistido
  const store = getDemoStore();
  const bakery = store.bakeries.find((b) => b.id === session.bakeryId)!;
  const pricingRules = store.pricingRules.filter(
    (r) => r.bakery_id === session.bakeryId && r.is_active
  );
  const orders = store.orders
    .filter((o) => o.bakery_id === session.bakeryId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const auditLogs = store.auditLogs
    .filter((l) => l.bakery_id === session.bakeryId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  return NextResponse.json({
    source: 'demo',
    session,
    bakery,
    pricingRules,
    orders,
    auditLogs,
    capacityDays: buildCapacityMap(bakery, orders),
  });
}
