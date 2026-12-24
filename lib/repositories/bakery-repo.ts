import { getDemoBakeryBundle } from '@/lib/demo-data';
import { getSupabaseServerClient } from '@/lib/supabase/server';
import type {
  Bakery,
  BakeryPricingRule,
  OrderAddon,
  PublicBakeryBundle,
} from '@/types/database';

/**
 * Carga la configuración pública de una pastelería por `slug`.
 * Multi-tenant estricto: todas las reglas y extras se consultan filtrados por `bakery.id`.
 */
export async function getBakeryBundleBySlug(
  slug: string
): Promise<PublicBakeryBundle | null> {
  const normalizedSlug = slug.trim().toLowerCase();
  if (!normalizedSlug) {
    return null;
  }

  const supabase = getSupabaseServerClient();
  if (!supabase) {
    return getDemoBakeryBundle(normalizedSlug);
  }

  const { data: bakeryData, error: bakeryError } = await supabase
    .from('bakeries')
    .select('*')
    .eq('slug', normalizedSlug)
    .eq('is_active', true)
    .maybeSingle();

  if (bakeryError || !bakeryData) {
    // Si aún no hay datos sembrados para el slug demo, mostrar el fallback local
    if (bakeryError) {
      console.warn('[bakery-repo] Error leyendo bakeries:', bakeryError.message);
    }
    return getDemoBakeryBundle(normalizedSlug);
  }

  const bakery = bakeryData as Bakery;

  const [rulesResult, addonsResult] = await Promise.all([
    supabase
      .from('bakery_pricing_rules')
      .select('*')
      .eq('bakery_id', bakery.id)
      .eq('is_active', true),
    supabase
      .from('order_addons')
      .select('*')
      .eq('bakery_id', bakery.id)
      .eq('is_active', true)
      .order('sort_order', { ascending: true }),
  ]);

  if (rulesResult.error || addonsResult.error) {
    console.error('[bakery-repo] Error cargando catálogo multi-tenant', {
      bakeryId: bakery.id,
      rulesError: rulesResult.error?.message,
      addonsError: addonsResult.error?.message,
    });
    return null;
  }

  return {
    bakery,
    pricingRules: (rulesResult.data ?? []) as BakeryPricingRule[],
    addons: (addonsResult.data ?? []) as OrderAddon[],
    source: 'supabase',
  };
}
