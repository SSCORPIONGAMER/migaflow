import { DEMO_BAKERY_ID } from '@/lib/demo-data';
import { getSupabaseServerClient, isSupabaseServerConfigured } from '@/lib/supabase/server';
import type { BakeryUser, UserRole } from '@/types/database';

export interface StaffSessionContext {
  source: 'supabase' | 'demo';
  bakeryId: string;
  userId: string;
  role: UserRole;
  fullName: string;
  email: string;
}

/**
 * Resuelve el usuario autenticado de staff y su `bakery_id` estricto.
 *
 * - Con `.env.local` (Supabase configurado): valida el Bearer token JWT contra
 *   Supabase Auth y consulta `bakery_users` con `is_active = true`.
 * - Sin `.env.local`: devuelve contexto de modo demo local automático para
 *   facilitar pruebas rápidas y demos comerciales.
 */
export async function resolveStaffSession(
  request: Request
): Promise<
  | { ok: true; session: StaffSessionContext }
  | { ok: false; status: number; error: string }
> {
  if (!isSupabaseServerConfigured()) {
    const requestedRoleHeader = request.headers.get('x-demo-role');
    const role: UserRole =
      requestedRoleHeader === 'advisor' || requestedRoleHeader === 'baker'
        ? requestedRoleHeader
        : 'owner';
    return {
      ok: true,
      session: {
        source: 'demo',
        bakeryId: DEMO_BAKERY_ID,
        userId: `demo-${role}`,
        role,
        fullName:
          role === 'owner'
            ? 'Sofía Méndez (Demo)'
            : role === 'advisor'
              ? 'Camila Rojas (Demo)'
              : 'Mateo Álvarez (Demo)',
        email: `${role}@dulcehorno.demo`,
      },
    };
  }

  const authHeader = request.headers.get('authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'Sesión requerida. Inicia sesión con tu cuenta de staff.',
    };
  }

  const supabase = getSupabaseServerClient({ useServiceRole: true });
  if (!supabase) {
    return {
      ok: false,
      status: 500,
      error: 'Supabase no está disponible en el servidor.',
    };
  }

  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userData.user) {
    return {
      ok: false,
      status: 401,
      error: 'Token de sesión inválido o expirado.',
    };
  }

  const { data: membershipData, error: membershipError } = await supabase
    .from('bakery_users')
    .select('*')
    .eq('user_id', userData.user.id)
    .eq('is_active', true)
    .limit(1)
    .maybeSingle();

  if (membershipError || !membershipData) {
    return {
      ok: false,
      status: 403,
      error: 'Tu usuario no está asignado a ninguna pastelería activa.',
    };
  }

  const membership = membershipData as BakeryUser;
  return {
    ok: true,
    session: {
      source: 'supabase',
      bakeryId: membership.bakery_id,
      userId: userData.user.id,
      role: membership.role,
      fullName: membership.full_name,
      email: membership.email,
    },
  };
}
