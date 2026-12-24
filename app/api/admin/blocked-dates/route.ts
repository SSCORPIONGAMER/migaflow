import { NextResponse } from 'next/server';
import { getDemoStore, saveDemoStore } from '@/lib/demo-store';
import { canManageOrders } from '@/lib/order-state-machine';
import { resolveStaffSession } from '@/lib/supabase/auth';
import { getSupabaseServerClient } from '@/lib/supabase/server';
import type { Bakery } from '@/types/database';

/**
 * POST /api/admin/blocked-dates
 * Alterna (bloquea / desbloquea) una fecha YYYY-MM-DD en `bakeries.blocked_dates`.
 */
export async function POST(request: Request) {
  const auth = await resolveStaffSession(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  if (!canManageOrders(session.role)) {
    return NextResponse.json(
      { error: 'Sin permisos para modificar agenda.' },
      { status: 403 }
    );
  }

  let body: { dayKey?: string };
  try {
    body = (await request.json()) as { dayKey?: string };
  } catch {
    return NextResponse.json({ error: 'Cuerpo JSON inválido.' }, { status: 400 });
  }

  const dayKey = (body.dayKey ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) {
    return NextResponse.json(
      { error: 'Formato de fecha inválido (usa YYYY-MM-DD).' },
      { status: 400 }
    );
  }

  function toggleDate(current: string[]): string[] {
    return current.includes(dayKey)
      ? current.filter((d) => d !== dayKey)
      : [...current, dayKey].sort();
  }

  if (session.source === 'supabase') {
    const supabase = getSupabaseServerClient({ useServiceRole: true })!;
    const { data: bakeryData, error: readErr } = await supabase
      .from('bakeries')
      .select('id, blocked_dates')
      .eq('id', session.bakeryId)
      .single();

    if (readErr || !bakeryData) {
      return NextResponse.json(
        { error: 'No se pudo cargar la pastelería.' },
        { status: 500 }
      );
    }

    const nextBlocked = toggleDate((bakeryData as Pick<Bakery, 'blocked_dates'>).blocked_dates ?? []);
    const { error: updateErr } = await supabase
      .from('bakeries')
      .update({
        blocked_dates: nextBlocked,
        updated_at: new Date().toISOString(),
      } as never)
      .eq('id', session.bakeryId);

    if (updateErr) {
      return NextResponse.json(
        { error: 'No se pudo actualizar las fechas bloqueadas.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ blocked_dates: nextBlocked });
  }

  // Modo demo local
  const store = getDemoStore();
  const bakery = store.bakeries.find((b) => b.id === session.bakeryId);
  if (!bakery) {
    return NextResponse.json({ error: 'Pastelería no encontrada.' }, { status: 404 });
  }
  bakery.blocked_dates = toggleDate(bakery.blocked_dates);
  bakery.updated_at = new Date().toISOString();
  saveDemoStore(store);

  return NextResponse.json({ blocked_dates: bakery.blocked_dates });
}
