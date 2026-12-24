import type {
  Bakery,
  BakeryPricingRule,
  OrderAddon,
  PublicBakeryBundle,
} from '../types/database.ts';

export const DEMO_BAKERY_ID = '11111111-1111-4111-8111-111111111111';

export const DEMO_BAKERY: Bakery = {
  id: DEMO_BAKERY_ID,
  slug: 'dulce-horno',
  name: 'Dulce Horno Artesanal',
  whatsapp_phone: '573001234567',
  currency: 'COP',
  locale: 'es-CO',
  daily_capacity: 6,
  deposit_percentage: 50,
  min_lead_hours: 48,
  blocked_dates: ['2026-12-25', '2027-01-01'],
  logo_url: null,
  primary_color: '#B45309',
  is_active: true,
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
};

export const DEMO_PRICING_RULES: BakeryPricingRule[] = [
  {
    id: '22222222-2222-4222-8222-222222222201',
    bakery_id: DEMO_BAKERY_ID,
    coverage_type: 'cream',
    display_name: 'Crema',
    description:
      'Acabado suave con crema chantilly o buttercream. Ideal para diseños orgánicos, degradados y sabores frescos.',
    price_per_lb: 65000,
    min_lbs: 1,
    portions_per_lb: 12,
    min_lead_hours: 48,
    rush_fee: 25000,
    deposit_percentage: 50,
    is_active: true,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  },
  {
    id: '22222222-2222-4222-8222-222222222202',
    bakery_id: DEMO_BAKERY_ID,
    coverage_type: 'fondant',
    display_name: 'Pastillaje / Fondant',
    description:
      'Bordes rectos y lisos rígidos. Permite figuras 3D, letras moldeadas y acabados de precisión.',
    price_per_lb: 92000,
    min_lbs: 2,
    portions_per_lb: 10,
    min_lead_hours: 72,
    rush_fee: 40000,
    deposit_percentage: 50,
    is_active: true,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  },
  {
    id: '22222222-2222-4222-8222-222222222203',
    bakery_id: DEMO_BAKERY_ID,
    coverage_type: 'semi_naked',
    display_name: 'Semi-desnuda',
    description:
      'Capa fina de buttercream donde se entrevé el bizcocho. Estilo rústico, elegante y ligero.',
    price_per_lb: 60000,
    min_lbs: 1,
    portions_per_lb: 12,
    min_lead_hours: 48,
    rush_fee: 20000,
    deposit_percentage: 50,
    is_active: true,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  },
];

export const DEMO_ADDONS: OrderAddon[] = [
  {
    id: '33333333-3333-4333-8333-333333333301',
    bakery_id: DEMO_BAKERY_ID,
    name: 'Impresión comestible',
    description:
      'Lámina de azúcar personalizada en alta resolución (foto, logo o ilustración).',
    category: 'decoration',
    pricing_type: 'flat',
    price: 18000,
    is_active: true,
    sort_order: 1,
    created_at: '2026-12-01T00:00:00.000Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333302',
    bakery_id: DEMO_BAKERY_ID,
    name: 'Topper personalizado',
    description:
      'Nombre, edad o figura decorativa en acrílico/cartulina laminada.',
    category: 'decoration',
    pricing_type: 'per_unit',
    price: 22000,
    is_active: true,
    sort_order: 2,
    created_at: '2026-12-01T00:00:00.000Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333303',
    bakery_id: DEMO_BAKERY_ID,
    name: 'Relleno premium',
    description:
      'Nutella, pistacho artesanal, frutos rojos reducidos o maracuyá con chocolate blanco.',
    category: 'decoration',
    pricing_type: 'per_lb',
    price: 15000,
    is_active: true,
    sort_order: 3,
    created_at: '2026-12-01T00:00:00.000Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333304',
    bakery_id: DEMO_BAKERY_ID,
    name: 'Piso adicional',
    description:
      'Estructura interna, dowels y montaje para torta de un nivel extra.',
    category: 'decoration',
    pricing_type: 'flat',
    price: 65000,
    is_active: true,
    sort_order: 4,
    created_at: '2026-12-01T00:00:00.000Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333305',
    bakery_id: DEMO_BAKERY_ID,
    name: 'Caja de 6 Cupcakes',
    description:
      'Cupcakes decorados a juego con la temática de la torta (buttercream suave).',
    category: 'bakery',
    pricing_type: 'per_unit',
    price: 36000,
    is_active: true,
    sort_order: 5,
    created_at: '2026-12-01T00:00:00.000Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333306',
    bakery_id: DEMO_BAKERY_ID,
    name: 'Caja de 6 Muffins',
    description:
      'Muffins artesanales esponjosos (chocolate chips, arándanos o vainilla).',
    category: 'bakery',
    pricing_type: 'per_unit',
    price: 30000,
    is_active: true,
    sort_order: 6,
    created_at: '2026-12-01T00:00:00.000Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333307',
    bakery_id: DEMO_BAKERY_ID,
    name: 'Postres en vaso',
    description:
      'Vasos individuales (cheesecake, tres leches, maracuyá o mousse de chocolate).',
    category: 'bakery',
    pricing_type: 'per_unit',
    price: 9500,
    is_active: true,
    sort_order: 7,
    created_at: '2026-12-01T00:00:00.000Z',
  },
];

export const CAKE_FLAVOR_OPTIONS = [
  'Vainilla francesa',
  'Chocolate húmedo',
  'Red velvet',
  'Naranja con amapola',
  'Limón y arándanos',
  'Zanahoria especiada',
] as const;

export const FILLING_FLAVOR_OPTIONS = [
  'Arequipe / Dulce de leche',
  'Ganache de chocolate',
  'Crema de queso',
  'Mermelada de frutos rojos',
  'Nutella (selecciona extra si aplica)',
  'Maracuyá',
] as const;

export const COMMON_ALLERGY_CHIPS = [
  'Frutos secos / Nueces',
  'Gluten / Trigo',
  'Lácteos',
  'Huevo',
  'Soya',
  'Maní',
] as const;

export function getDemoBakeryBundle(slug: string): PublicBakeryBundle | null {
  if (slug !== DEMO_BAKERY.slug) {
    return null;
  }
  return {
    bakery: DEMO_BAKERY,
    pricingRules: DEMO_PRICING_RULES,
    addons: DEMO_ADDONS,
    source: 'demo',
  };
}
