-- ============================================================================
-- SEED INICIAL — Pasteleria SaaS MVP (Fase A)
-- Idempotente: puede ejecutarse varias veces sin duplicar registros.
-- ============================================================================

-- 1. Pastelería de ejemplo (tenant)
insert into public.bakeries (
  id,
  slug,
  name,
  whatsapp_phone,
  currency,
  locale,
  daily_capacity,
  deposit_percentage,
  min_lead_hours,
  blocked_dates,
  logo_url,
  primary_color,
  is_active
)
values (
  '11111111-1111-4111-8111-111111111111',
  'dulce-horno',
  'Dulce Horno Artesanal',
  '573001234567',
  'COP',
  'es-CO',
  6,
  50,
  48,
  array['2026-12-25', '2027-01-01'],
  null,
  '#B45309',
  true
)
on conflict (slug) do update set
  name = excluded.name,
  whatsapp_phone = excluded.whatsapp_phone,
  currency = excluded.currency,
  locale = excluded.locale,
  daily_capacity = excluded.daily_capacity,
  deposit_percentage = excluded.deposit_percentage,
  min_lead_hours = excluded.min_lead_hours,
  blocked_dates = excluded.blocked_dates,
  primary_color = excluded.primary_color,
  is_active = excluded.is_active;

-- 2. Reglas de cotización por cobertura (cream, fondant y semi_naked)
insert into public.bakery_pricing_rules (
  id,
  bakery_id,
  coverage_type,
  display_name,
  description,
  price_per_lb,
  min_lbs,
  portions_per_lb,
  min_lead_hours,
  rush_fee,
  deposit_percentage,
  is_active
)
values
  (
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111111',
    'cream',
    'Crema',
    'Acabado suave con crema chantilly o buttercream. Ideal para diseños orgánicos, degradados y sabores frescos.',
    65000,
    1,
    12,
    48,
    25000,
    50,
    true
  ),
  (
    '22222222-2222-4222-8222-222222222202',
    '11111111-1111-4111-8111-111111111111',
    'fondant',
    'Pastillaje / Fondant',
    'Bordes rectos y lisos rígidos. Permite figuras 3D, letras moldeadas y acabados de precisión.',
    92000,
    2,
    10,
    72,
    40000,
    50,
    true
  ),
  (
    '22222222-2222-4222-8222-222222222203',
    '11111111-1111-4111-8111-111111111111',
    'semi_naked',
    'Semi-desnuda',
    'Capa fina de buttercream donde se entrevé el bizcocho. Estilo rústico, elegante y ligero.',
    60000,
    1,
    12,
    48,
    20000,
    50,
    true
  )
on conflict (bakery_id, coverage_type) do update set
  display_name = excluded.display_name,
  description = excluded.description,
  price_per_lb = excluded.price_per_lb,
  min_lbs = excluded.min_lbs,
  portions_per_lb = excluded.portions_per_lb,
  min_lead_hours = excluded.min_lead_hours,
  rush_fee = excluded.rush_fee,
  deposit_percentage = excluded.deposit_percentage,
  is_active = excluded.is_active;

-- 3. Extras de decoración + adicionales de mesa dulce / panadería
insert into public.order_addons (
  id,
  bakery_id,
  name,
  description,
  category,
  pricing_type,
  price,
  is_active,
  sort_order
)
values
  (
    '33333333-3333-4333-8333-333333333301',
    '11111111-1111-4111-8111-111111111111',
    'Impresión comestible',
    'Lámina de azúcar personalizada en alta resolución (foto, logo o ilustración).',
    'decoration',
    'flat',
    18000,
    true,
    1
  ),
  (
    '33333333-3333-4333-8333-333333333302',
    '11111111-1111-4111-8111-111111111111',
    'Topper personalizado',
    'Nombre, edad o figura decorativa en acrílico/cartulina laminada.',
    'decoration',
    'per_unit',
    22000,
    true,
    2
  ),
  (
    '33333333-3333-4333-8333-333333333303',
    '11111111-1111-4111-8111-111111111111',
    'Relleno premium',
    'Nutella, pistacho artesanal, frutos rojos reducidos o maracuyá con chocolate blanco.',
    'decoration',
    'per_lb',
    15000,
    true,
    3
  ),
  (
    '33333333-3333-4333-8333-333333333304',
    '11111111-1111-4111-8111-111111111111',
    'Piso adicional',
    'Estructura interna, dowels y montaje para torta de un nivel extra.',
    'decoration',
    'flat',
    65000,
    true,
    4
  ),
  (
    '33333333-3333-4333-8333-333333333305',
    '11111111-1111-4111-8111-111111111111',
    'Caja de 6 Cupcakes',
    'Cupcakes decorados a juego con la temática de la torta (buttercream suave).',
    'bakery',
    'per_unit',
    36000,
    true,
    5
  ),
  (
    '33333333-3333-4333-8333-333333333306',
    '11111111-1111-4111-8111-111111111111',
    'Caja de 6 Muffins',
    'Muffins artesanales esponjosos (chocolate chips, arándanos o vainilla).',
    'bakery',
    'per_unit',
    30000,
    true,
    6
  ),
  (
    '33333333-3333-4333-8333-333333333307',
    '11111111-1111-4111-8111-111111111111',
    'Postres en vaso',
    'Vasos individuales (cheesecake, tres leches, maracuyá o mousse de chocolate).',
    'bakery',
    'per_unit',
    9500,
    true,
    7
  )
on conflict (bakery_id, name) do update set
  description = excluded.description,
  category = excluded.category,
  pricing_type = excluded.pricing_type,
  price = excluded.price,
  is_active = excluded.is_active,
  sort_order = excluded.sort_order;

-- 4. Usuarios del staff (referencia)
-- Después de crear los usuarios en Supabase Auth, vincula sus UUID en bakery_users:
--
-- insert into public.bakery_users (bakery_id, user_id, role, full_name, email)
-- values
--   ('11111111-1111-4111-8111-111111111111', '<OWNER_AUTH_UUID>',   'owner',   'Sofía Méndez',  'sofia@dulcehorno.co'),
--   ('11111111-1111-4111-8111-111111111111', '<ADVISOR_AUTH_UUID>', 'advisor', 'Camila Rojas',  'ventas@dulcehorno.co'),
--   ('11111111-1111-4111-8111-111111111111', '<BAKER_AUTH_UUID>',   'baker',   'Mateo Álvarez', 'taller@dulcehorno.co');
