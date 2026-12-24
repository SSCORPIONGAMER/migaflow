import {
  PRODUCTION_STATUSES,
  type AddonPricingType,
  type CoverageType,
  type CustomOrder,
  type MoistureLevel,
  type OrderStatus,
  type TierSnapshotItem,
  type UserRole,
} from '../types/database.ts';

export type KitchenStatus =
  | 'CONFIRMADO_AGENDA'
  | 'EN_HORNO'
  | 'DECORANDO'
  | 'LISTO_PARA_ENTREGA';

export type KitchenBucket = 'today' | 'tomorrow' | 'upcoming';

/**
 * Extra sanitizado para taller: SIN precios unitarios ni subtotales.
 */
export type KitchenAddonItem = {
  addon_id: string;
  name: string;
  pricing_type: AddonPricingType;
  quantity: number;
};

/**
 * Proyección estricta para `/taller`.
 * Prohibido incluir: teléfonos, precios, totales, abonos ni comprobantes.
 */
export type KitchenOrderDTO = {
  id: string;
  order_code: string;
  status: KitchenStatus;
  version: number;
  photo_updated_since_confirm: boolean;
  customer_name: string;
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
  customer_notes: string | null;
  addons: KitchenAddonItem[];
  reference_image_url: string | null;
  suspected_fondant_image: boolean;
  mismatch_acknowledged: boolean;
  intense_color_acknowledged: boolean;
  cream_accepted_notice: boolean;
  bucket: KitchenBucket;
};

const PRODUCTION_SET = new Set<OrderStatus>(PRODUCTION_STATUSES);

const NEXT_KITCHEN_STATUS: Partial<Record<OrderStatus, KitchenStatus>> = {
  CONFIRMADO_AGENDA: 'EN_HORNO',
  EN_HORNO: 'DECORANDO',
  DECORANDO: 'LISTO_PARA_ENTREGA',
};

export function isKitchenStatus(status: OrderStatus): status is KitchenStatus {
  return PRODUCTION_SET.has(status);
}

export function canAccessKitchen(role: UserRole): boolean {
  return role === 'owner' || role === 'advisor' || role === 'baker';
}

export function getNextKitchenStatus(
  current: OrderStatus
): KitchenStatus | null {
  return NEXT_KITCHEN_STATUS[current] ?? null;
}

/**
 * Valida una transición de 1 toque en `/taller`.
 * Solo permite avanzar secuencialmente:
 * CONFIRMADO_AGENDA -> EN_HORNO -> DECORANDO -> LISTO_PARA_ENTREGA.
 */
export function validateKitchenTransition(
  currentStatus: OrderStatus,
  targetStatus: OrderStatus
): { ok: true; nextStatus: KitchenStatus } | { ok: false; error: string } {
  if (!isKitchenStatus(currentStatus)) {
    return {
      ok: false,
      error:
        'Solo los pedidos confirmados con anticipo pueden moverse en /taller.',
    };
  }
  const expectedNext = getNextKitchenStatus(currentStatus);
  if (!expectedNext) {
    return {
      ok: false,
      error: 'Este pedido ya está listo para entrega y no tiene otro paso en taller.',
    };
  }
  if (targetStatus !== expectedNext) {
    return {
      ok: false,
      error: `Transición inválida en taller: desde ${currentStatus} solo se puede pasar a ${expectedNext}.`,
    };
  }
  return { ok: true, nextStatus: expectedNext };
}

export const DEFAULT_KITCHEN_TIMEZONE = 'America/Bogota';

/**
 * Valida una zona horaria IANA y cae de forma segura a `America/Bogota`.
 */
export function resolveValidTimeZone(tz?: string | null): string {
  const candidate = (tz ?? '').trim();
  if (!candidate) return DEFAULT_KITCHEN_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return DEFAULT_KITCHEN_TIMEZONE;
  }
}

/**
 * Devuelve la clave calendario `YYYY-MM-DD` exacta en la zona horaria dada,
 * evitando desfases UTC al cruzar medianoche en el servidor.
 */
export function getDateKeyInTimeZone(
  date: Date,
  timeZone: string = DEFAULT_KITCHEN_TIMEZONE
): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: resolveValidTimeZone(timeZone),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

function dayKeyToOrdinal(dayKey: string): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / (1000 * 60 * 60 * 24));
}

/**
 * Clasifica la urgencia del pedido en `today`, `tomorrow` o `upcoming`
 * usando la misma zona horaria local en servidor, tabs y tarjetas.
 */
export function classifyKitchenBucket(
  deliveryIso: string,
  now: Date = new Date(),
  timeZone: string = DEFAULT_KITCHEN_TIMEZONE
): KitchenBucket {
  const delivery = new Date(deliveryIso);
  if (Number.isNaN(delivery.getTime()) || Number.isNaN(now.getTime())) {
    return 'upcoming';
  }
  const safeTz = resolveValidTimeZone(timeZone);
  const diffDays =
    dayKeyToOrdinal(getDateKeyInTimeZone(delivery, safeTz)) -
    dayKeyToOrdinal(getDateKeyInTimeZone(now, safeTz));
  if (diffDays <= 0) return 'today';
  if (diffDays === 1) return 'tomorrow';
  return 'upcoming';
}

export const KITCHEN_BUCKET_LABELS: Record<KitchenBucket, string> = {
  today: 'HOY',
  tomorrow: 'MAÑANA',
  upcoming: 'PRÓXIMO',
};

/**
 * Sanitiza un pedido completo `CustomOrder` al DTO de cocina sin datos sensibles.
 */
export function toKitchenOrderDTO(
  order: CustomOrder,
  now: Date = new Date(),
  photoUpdatedSinceConfirm = false,
  timeZone: string = DEFAULT_KITCHEN_TIMEZONE
): KitchenOrderDTO {
  const creamAcceptedNotice =
    order.coverage_type === 'cream' &&
    Boolean(order.reference_image_url) &&
    order.mismatch_acknowledged;

  return {
    id: order.id,
    order_code: order.order_code,
    status: order.status as KitchenStatus,
    version: order.version,
    photo_updated_since_confirm: photoUpdatedSinceConfirm,
    customer_name: order.customer_name,
    coverage_type: order.coverage_type,
    lbs: Number(order.lbs),
    tiers_snapshot: Array.isArray(order.tiers_snapshot)
      ? order.tiers_snapshot
      : [],
    moisture_level: order.moisture_level ?? 'dry',
    requested_portions: Number(order.requested_portions),
    delivery_datetime: order.delivery_datetime,
    cake_flavor: order.cake_flavor,
    filling_flavor: order.filling_flavor,
    dedication_text: order.dedication_text,
    allergies: order.allergies,
    customer_notes: order.customer_notes,
    addons: (order.addons_snapshot ?? []).map((item) => ({
      addon_id: item.addon_id,
      name: item.name,
      pricing_type: item.pricing_type,
      quantity: item.quantity,
    })),
    reference_image_url: order.reference_image_url,
    suspected_fondant_image: Boolean(order.suspected_fondant_image),
    mismatch_acknowledged: Boolean(order.mismatch_acknowledged),
    intense_color_acknowledged: Boolean(order.intense_color_acknowledged),
    cream_accepted_notice: creamAcceptedNotice,
    bucket: classifyKitchenBucket(order.delivery_datetime, now, timeZone),
  };
}

/**
 * Filtra estrictamente por `bakery_id` y `PRODUCTION_STATUSES`, ordena por
 * urgencia (`delivery_datetime` ascendente) y sanitiza cada pedido.
 */
export function buildKitchenQueue(
  orders: ReadonlyArray<CustomOrder>,
  bakeryId: string,
  now: Date = new Date(),
  photoUpdatedOrderIds: ReadonlySet<string> = new Set(),
  timeZone: string = DEFAULT_KITCHEN_TIMEZONE
): KitchenOrderDTO[] {
  return orders
    .filter(
      (order) => order.bakery_id === bakeryId && isKitchenStatus(order.status)
    )
    .sort((a, b) => a.delivery_datetime.localeCompare(b.delivery_datetime))
    .map((order) =>
      toKitchenOrderDTO(order, now, photoUpdatedOrderIds.has(order.id), timeZone)
    );
}

export const COVERAGE_BADGE_META: Record<
  CoverageType,
  { label: string; className: string; printClassName: string }
> = {
  cream: {
    label: 'CREMA',
    className: 'bg-sky-50 text-sky-950 border-sky-700',
    printClassName: 'print:bg-white print:text-black print:border-black',
  },
  fondant: {
    label: 'PASTILLAJE',
    className: 'bg-slate-900 text-white border-slate-900',
    printClassName: 'print:bg-white print:text-black print:border-black',
  },
  semi_naked: {
    label: 'SEMI-DESNUDA',
    className: 'bg-stone-100 text-stone-900 border-stone-600',
    printClassName: 'print:bg-white print:text-black print:border-black',
  },
  other: {
    label: 'ESPECIAL',
    className: 'bg-slate-200 text-slate-900 border-slate-700',
    printClassName: 'print:bg-white print:text-black print:border-black',
  },
};

export const KITCHEN_STEP_LABELS: Record<KitchenStatus, string> = {
  CONFIRMADO_AGENDA: 'Confirmado en agenda',
  EN_HORNO: 'En horno',
  DECORANDO: 'Decorando',
  LISTO_PARA_ENTREGA: 'Listo para entrega',
};

export const KITCHEN_NEXT_BUTTON_LABELS: Partial<Record<KitchenStatus, string>> = {
  CONFIRMADO_AGENDA: 'Pasar a En horno',
  EN_HORNO: 'Pasar a Decorando',
  DECORANDO: 'Marcar Listo para entrega',
};
