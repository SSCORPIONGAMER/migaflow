/**
 * Tipos de dominio y contrato de base de datos PostgreSQL / Supabase.
 * Multi-tenant estricto: toda entidad operativa está aislada por `bakery_id`.
 */

export type UserRole = 'owner' | 'advisor' | 'baker';

export type CoverageType = 'cream' | 'fondant' | 'semi_naked' | 'other';

export type OrderStatus =
  | 'BORRADOR'
  | 'REVISION_ENCARGADO'
  | 'OBSERVADO_CLIENTE'
  | 'ESCALADO_MANUAL'
  | 'ESPERANDO_ANTICIPO'
  | 'VALIDANDO_PAGO'
  | 'CONFIRMADO_AGENDA'
  | 'EN_HORNO'
  | 'DECORANDO'
  | 'LISTO_PARA_ENTREGA'
  | 'ENTREGADO'
  | 'INCIDENCIA'
  | 'ARCHIVADO_SIN_CUPO'
  | 'CANCELADO';

export type AddonPricingType = 'flat' | 'per_lb' | 'per_unit';

export type AddonCategory = 'decoration' | 'bakery';

export type MoistureLevel = 'dry' | 'semi_soaked' | 'soaked';

export type TierSnapshotItem = {
  tier: number;
  lbs: number;
};

export type Bakery = {
  id: string;
  slug: string;
  name: string;
  whatsapp_phone: string;
  currency: string;
  locale: string;
  daily_capacity: number;
  deposit_percentage: number;
  min_lead_hours: number;
  blocked_dates: string[];
  logo_url: string | null;
  primary_color: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type BakeryUser = {
  id: string;
  bakery_id: string;
  user_id: string;
  role: UserRole;
  full_name: string;
  email: string;
  is_active: boolean;
  created_at: string;
}

export type BakeryPricingRule = {
  id: string;
  bakery_id: string;
  coverage_type: CoverageType;
  display_name: string;
  description: string | null;
  price_per_lb: number;
  min_lbs: number;
  portions_per_lb: number;
  min_lead_hours: number;
  rush_fee: number;
  deposit_percentage: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type OrderAddon = {
  id: string;
  bakery_id: string;
  name: string;
  description: string | null;
  category: AddonCategory;
  pricing_type: AddonPricingType;
  price: number;
  is_active: boolean;
  sort_order: number;
  created_at: string;
}

export interface AddonSnapshotItem {
  addon_id: string;
  name: string;
  pricing_type: AddonPricingType;
  unit_price: number;
  quantity: number;
  line_total: number;
}

export type QuoteWarningCode =
  | 'BELOW_MIN_LBS'
  | 'PORTIONS_EXCEED_CAPACITY'
  | 'RUSH_ORDER_LEAD_TIME'
  | 'CREAM_VS_FONDANT_MISMATCH'
  | 'INVALID_DELIVERY_DATE'
  | 'INVALID_TIER_STRUCTURE'
  | 'MOISTURE_EXCEEDS_MAX_TIERS';

export interface QuoteWarning {
  code: QuoteWarningCode;
  severity: 'warning' | 'critical';
  field:
    | 'lbs'
    | 'requested_portions'
    | 'delivery_datetime'
    | 'reference_image'
    | 'tiers_snapshot'
    | 'moisture_level';
  message: string;
}

export type CustomOrder = {
  id: string;
  bakery_id: string;
  order_code: string;
  status: OrderStatus;
  version: number;

  // Cliente
  customer_name: string;
  customer_phone: string;
  customer_notes: string | null;

  // Especificación del producto
  coverage_type: CoverageType;
  lbs: number;
  tiers_snapshot: TierSnapshotItem[];
  moisture_level: MoistureLevel;
  requested_portions: number;
  delivery_datetime: string;
  cake_flavor: string;
  filling_flavor: string;
  dedication_text: string | null;
  allergies: string | null;

  // Candado visual crema vs. pastillaje y pigmentos intensos
  reference_image_url: string | null;
  reference_image_path: string | null;
  suspected_fondant_image: boolean;
  mismatch_acknowledged: boolean;
  intense_color_acknowledged: boolean;

  // Snapshot financiero inmutable
  unit_price_per_lb: number;
  base_total: number;
  addons_snapshot: AddonSnapshotItem[];
  addons_total: number;
  applied_rush_fee: number;
  calculated_total: number;
  deposit_percentage: number;
  deposit_required: number;
  deposit_paid_amount: number;
  payment_receipt_url: string | null;

  // Primer filtro (fallo seguro)
  filter_warnings: QuoteWarning[];
  observation_reason: string | null;
  manual_override_reason: string | null;

  // Fechas operativas
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}

export type OrderAuditLog = {
  id: string;
  bakery_id: string;
  order_id: string;
  order_version: number;
  actor_user_id: string | null;
  actor_role: UserRole | 'system' | 'customer';
  action: string;
  previous_status: OrderStatus | null;
  new_status: OrderStatus | null;
  reason: string | null;
  diff_json: Record<string, unknown> | null;
  created_at: string;
}

/** Conjunto de estados que SÍ consumen cupo diario y aparecen en /taller. */
export const PRODUCTION_STATUSES: readonly OrderStatus[] = [
  'CONFIRMADO_AGENDA',
  'EN_HORNO',
  'DECORANDO',
  'LISTO_PARA_ENTREGA',
] as const;

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  BORRADOR: 'Borrador',
  REVISION_ENCARGADO: 'En revisión del encargado',
  OBSERVADO_CLIENTE: 'Observado — requiere ajuste',
  ESCALADO_MANUAL: 'Escalado manual',
  ESPERANDO_ANTICIPO: 'Esperando anticipo',
  VALIDANDO_PAGO: 'Validando pago',
  CONFIRMADO_AGENDA: 'Confirmado en agenda',
  EN_HORNO: 'En horno',
  DECORANDO: 'Decorando',
  LISTO_PARA_ENTREGA: 'Listo para entrega',
  ENTREGADO: 'Entregado',
  INCIDENCIA: 'Incidencia',
  ARCHIVADO_SIN_CUPO: 'Archivado sin cupo',
  CANCELADO: 'Cancelado',
};

export const COVERAGE_LABELS: Record<CoverageType, string> = {
  cream: 'Crema',
  fondant: 'Pastillaje / Fondant',
  semi_naked: 'Semi-desnuda',
  other: 'Otro',
};

export const MOISTURE_LABELS: Record<MoistureLevel, string> = {
  dry: 'Seco / Tradicional',
  semi_soaked: 'Semirremojado',
  soaked: 'Remojado (Tres Leches / Envinada)',
};

export const ADDON_CATEGORY_LABELS: Record<AddonCategory, string> = {
  decoration: 'Decoración y extras de torta',
  bakery: 'Mesa dulce y acompañantes',
};

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  baker: 'Pastelero',
  advisor: 'Asesor',
  owner: 'Dueño',
};

export const AUDIT_ACTOR_ROLE_LABELS: Record<
  UserRole | 'system' | 'customer',
  string
> = {
  ...USER_ROLE_LABELS,
  customer: 'Cliente',
  system: 'Sistema',
};

export interface PublicBakeryBundle {
  bakery: Bakery;
  pricingRules: BakeryPricingRule[];
  addons: OrderAddon[];
  source: 'supabase' | 'demo';
}

export interface Database {
  public: {
    Tables: {
      bakeries: {
        Row: Bakery;
        Insert: Partial<Bakery> & Pick<Bakery, 'slug' | 'name' | 'whatsapp_phone'>;
        Update: Partial<Bakery>;
        Relationships: [];
      };
      bakery_users: {
        Row: BakeryUser;
        Insert: Omit<BakeryUser, 'id' | 'created_at'>;
        Update: Partial<BakeryUser>;
        Relationships: [];
      };
      bakery_pricing_rules: {
        Row: BakeryPricingRule;
        Insert: Omit<BakeryPricingRule, 'id' | 'created_at' | 'updated_at'>;
        Update: Partial<BakeryPricingRule>;
        Relationships: [];
      };
      order_addons: {
        Row: OrderAddon;
        Insert: Omit<OrderAddon, 'id' | 'created_at'>;
        Update: Partial<OrderAddon>;
        Relationships: [];
      };
      custom_orders: {
        Row: CustomOrder;
        Insert: Omit<CustomOrder, 'id' | 'created_at' | 'updated_at'>;
        Update: Partial<CustomOrder>;
        Relationships: [];
      };
      order_audit_logs: {
        Row: OrderAuditLog;
        Insert: Omit<OrderAuditLog, 'id' | 'created_at'>;
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_bakery_member: {
        Args: { target_bakery_id: string };
        Returns: boolean;
      };
    };
    Enums: {
      user_role: UserRole;
      coverage_type: CoverageType;
      order_status: OrderStatus;
    };
    CompositeTypes: Record<string, never>;
  };
}
