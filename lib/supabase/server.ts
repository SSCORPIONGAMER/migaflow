import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';

export function isSupabaseServerConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

/**
 * Cliente Supabase para Server Components y Route Handlers.
 * Usa `SUPABASE_SERVICE_ROLE_KEY` solo en servidor cuando está disponible
 * (necesario para mutaciones públicas controladas como POST /api/orders).
 */
export function getSupabaseServerClient(
  options: { useServiceRole?: boolean } = {}
): SupabaseClient<Database> | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !anonKey) {
    return null;
  }

  const key = options.useServiceRole && serviceKey ? serviceKey : anonKey;
  return createClient<Database>(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
