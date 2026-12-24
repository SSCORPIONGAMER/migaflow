-- ============================================================================
-- REFERENCIA DE ESQUEMA POSTGRESQL / SUPABASE (Multi-tenant estricto)
-- ============================================================================
-- Usa exactamente los ENUM y tablas del MVP.
-- Si tu base de datos ya tiene estas definiciones, ejecuta solo seed.sql.

create extension if not exists "pgcrypto";

-- ENUMs exactos
do $$ begin
  create type user_role as enum ('owner', 'advisor', 'baker');
exception when duplicate_object then null; end $$;

do $$ begin
  create type coverage_type as enum ('cream', 'fondant', 'semi_naked', 'other');
exception when duplicate_object then null; end $$;

do $$ begin
  create type order_status as enum (
    'BORRADOR',
    'REVISION_ENCARGADO',
    'OBSERVADO_CLIENTE',
    'ESCALADO_MANUAL',
    'ESPERANDO_ANTICIPO',
    'VALIDANDO_PAGO',
    'CONFIRMADO_AGENDA',
    'EN_HORNO',
    'DECORANDO',
    'LISTO_PARA_ENTREGA',
    'ENTREGADO',
    'INCIDENCIA',
    'ARCHIVADO_SIN_CUPO',
    'CANCELADO'
  );
exception when duplicate_object then null; end $$;

-- 1. Pastelerías (Tenants)
create table if not exists public.bakeries (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  whatsapp_phone text not null,
  currency text not null default 'COP',
  locale text not null default 'es-CO',
  daily_capacity integer not null default 6 check (daily_capacity >= 0),
  deposit_percentage numeric(5,2) not null default 50 check (deposit_percentage between 0 and 100),
  min_lead_hours integer not null default 48 check (min_lead_hours >= 0),
  blocked_dates text[] not null default '{}',
  logo_url text,
  primary_color text default '#B45309',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Usuarios por pastelería
create table if not exists public.bakery_users (
  id uuid primary key default gen_random_uuid(),
  bakery_id uuid not null references public.bakeries(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role user_role not null,
  full_name text not null,
  email text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (bakery_id, user_id)
);

-- 3. Reglas de cotización por cobertura y pastelería
create table if not exists public.bakery_pricing_rules (
  id uuid primary key default gen_random_uuid(),
  bakery_id uuid not null references public.bakeries(id) on delete cascade,
  coverage_type coverage_type not null,
  display_name text not null,
  description text,
  price_per_lb numeric(12,2) not null check (price_per_lb >= 0),
  min_lbs numeric(6,2) not null default 1 check (min_lbs > 0),
  portions_per_lb numeric(6,2) not null default 10 check (portions_per_lb > 0),
  min_lead_hours integer not null default 48 check (min_lead_hours >= 0),
  rush_fee numeric(12,2) not null default 0 check (rush_fee >= 0),
  deposit_percentage numeric(5,2) not null default 50 check (deposit_percentage between 0 and 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (bakery_id, coverage_type)
);

-- 4. Extras / Add-ons
create table if not exists public.order_addons (
  id uuid primary key default gen_random_uuid(),
  bakery_id uuid not null references public.bakeries(id) on delete cascade,
  name text not null,
  description text,
  category text not null default 'decoration' check (category in ('decoration', 'bakery')),
  pricing_type text not null check (pricing_type in ('flat', 'per_lb', 'per_unit')),
  price numeric(12,2) not null check (price >= 0),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (bakery_id, name)
);

-- 5. Pedidos personalizados (con snapshot financiero inmutable)
create table if not exists public.custom_orders (
  id uuid primary key default gen_random_uuid(),
  bakery_id uuid not null references public.bakeries(id) on delete cascade,
  order_code text not null unique,
  status order_status not null default 'BORRADOR',
  version integer not null default 1 check (version >= 1),

  customer_name text not null,
  customer_phone text not null,
  customer_notes text,

  coverage_type coverage_type not null,
  lbs numeric(6,2) not null check (lbs > 0),
  tiers_snapshot jsonb not null default '[]'::jsonb,
  moisture_level text not null default 'dry' check (moisture_level in ('dry', 'semi_soaked', 'soaked')),
  requested_portions integer not null check (requested_portions > 0),
  delivery_datetime timestamptz not null,
  cake_flavor text not null,
  filling_flavor text not null,
  dedication_text text,
  allergies text,

  reference_image_url text,
  reference_image_path text,
  suspected_fondant_image boolean not null default false,
  mismatch_acknowledged boolean not null default false,
  intense_color_acknowledged boolean not null default false,

  unit_price_per_lb numeric(12,2) not null,
  base_total numeric(12,2) not null,
  addons_snapshot jsonb not null default '[]'::jsonb,
  addons_total numeric(12,2) not null default 0,
  applied_rush_fee numeric(12,2) not null default 0,
  calculated_total numeric(12,2) not null,
  deposit_percentage numeric(5,2) not null,
  deposit_required numeric(12,2) not null,
  deposit_paid_amount numeric(12,2) not null default 0,
  payment_receipt_url text,

  filter_warnings jsonb not null default '[]'::jsonb,
  observation_reason text,
  manual_override_reason text,

  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_custom_orders_bakery_status
  on public.custom_orders (bakery_id, status);
create index if not exists idx_custom_orders_bakery_delivery
  on public.custom_orders (bakery_id, delivery_datetime);

-- 6. Auditoría inmutable de pedidos
create table if not exists public.order_audit_logs (
  id uuid primary key default gen_random_uuid(),
  bakery_id uuid not null references public.bakeries(id) on delete cascade,
  order_id uuid not null references public.custom_orders(id) on delete cascade,
  order_version integer not null,
  actor_user_id uuid references auth.users(id),
  actor_role text not null,
  action text not null,
  previous_status order_status,
  new_status order_status,
  reason text,
  diff_json jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_order_audit_logs_bakery_order
  on public.order_audit_logs (bakery_id, order_id, created_at desc);

-- ============================================================================
-- RLS (Row Level Security) estricto por bakery_id
-- ============================================================================
alter table public.bakeries enable row level security;
alter table public.bakery_users enable row level security;
alter table public.bakery_pricing_rules enable row level security;
alter table public.order_addons enable row level security;
alter table public.custom_orders enable row level security;
alter table public.order_audit_logs enable row level security;

-- Helper: ¿El usuario autenticado pertenece al tenant?
create or replace function public.is_bakery_member(target_bakery_id uuid)
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1
    from public.bakery_users bu
    where bu.bakery_id = target_bakery_id
      and bu.user_id = auth.uid()
      and bu.is_active = true
  );
$$;

-- Lectura pública controlada del catálogo activo para el cotizador /[slug]
drop policy if exists "Public can read active bakeries" on public.bakeries;
create policy "Public can read active bakeries"
  on public.bakeries for select
  using (is_active = true);

drop policy if exists "Public can read active pricing rules" on public.bakery_pricing_rules;
create policy "Public can read active pricing rules"
  on public.bakery_pricing_rules for select
  using (is_active = true);

drop policy if exists "Public can read active addons" on public.order_addons;
create policy "Public can read active addons"
  on public.order_addons for select
  using (is_active = true);

-- Miembros aislados por bakery_id
drop policy if exists "Members read own bakery users" on public.bakery_users;
create policy "Members read own bakery users"
  on public.bakery_users for select
  using (public.is_bakery_member(bakery_id));

drop policy if exists "Members manage own bakery orders" on public.custom_orders;
create policy "Members manage own bakery orders"
  on public.custom_orders for all
  using (public.is_bakery_member(bakery_id))
  with check (public.is_bakery_member(bakery_id));

drop policy if exists "Members read own bakery audit logs" on public.order_audit_logs;
create policy "Members read own bakery audit logs"
  on public.order_audit_logs for select
  using (public.is_bakery_member(bakery_id));

drop policy if exists "Members insert own bakery audit logs" on public.order_audit_logs;
create policy "Members insert own bakery audit logs"
  on public.order_audit_logs for insert
  with check (public.is_bakery_member(bakery_id));

-- Nota: la creación pública de pedidos (POST /api/orders) y consulta pública
-- por /p/[order_code] se realizan vía API route de servidor con validación
-- determinista y aislamiento estricto por bakery_id.

-- Storage bucket para fotos de referencia y comprobantes
insert into storage.buckets (id, name, public)
values ('order-references', 'order-references', false)
on conflict (id) do nothing;

-- ============================================================================
-- MIGRACIÓN SEGURA (si la BD ya existía antes de estas 6 mejoras)
-- ============================================================================
alter table public.order_addons
  add column if not exists category text not null default 'decoration'
  check (category in ('decoration', 'bakery'));

alter table public.custom_orders
  add column if not exists tiers_snapshot jsonb not null default '[]'::jsonb;

alter table public.custom_orders
  add column if not exists moisture_level text not null default 'dry'
  check (moisture_level in ('dry', 'semi_soaked', 'soaked'));

alter table public.custom_orders
  add column if not exists intense_color_acknowledged boolean not null default false;
