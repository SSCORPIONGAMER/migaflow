import {
  PRODUCTION_STATUSES,
  type CustomOrder,
  type OrderAuditLog,
  type OrderStatus,
  type QuoteWarning,
  type UserRole,
} from '../types/database.ts';

export type EditableOrderField =
  | 'coverage_type'
  | 'lbs'
  | 'requested_portions'
  | 'delivery_datetime'
  | 'reference_image'
  | 'dedication_text'
  | 'allergies';

const PRODUCTION_STATUS_SET = new Set<OrderStatus>(PRODUCTION_STATUSES);

/**
 * Normaliza un timestamp ISO a clave de fecha YYYY-MM-DD (UTC).
 */
export function toDayKey(isoDatetime: string): string {
  const date = new Date(isoDatetime);
  if (Number.isNaN(date.getTime())) {
    return isoDatetime.slice(0, 10);
  }
  return date.toISOString().slice(0, 10);
}

/**
 * Cuenta cuántos cupos diarios consume un conjunto de pedidos de UNA pastelería.
 * Regla de oro: SOLO cuentan estados de producción confirmados con anticipo
 * (`CONFIRMADO_AGENDA`, `EN_HORNO`, `DECORANDO`, `LISTO_PARA_ENTREGA`).
 */
export function countDailyCapacityUsage(
  orders: ReadonlyArray<Pick<CustomOrder, 'bakery_id' | 'status' | 'delivery_datetime'>>,
  bakeryId: string,
  dayKey: string
): number {
  let count = 0;
  for (const order of orders) {
    if (order.bakery_id !== bakeryId) continue;
    if (!PRODUCTION_STATUS_SET.has(order.status)) continue;
    if (toDayKey(order.delivery_datetime) === dayKey) {
      count += 1;
    }
  }
  return count;
}

/**
 * Verifica si aún queda cupo disponible en una fecha para una pastelería.
 */
export function hasCapacityForDay(params: {
  orders: ReadonlyArray<Pick<CustomOrder, 'bakery_id' | 'status' | 'delivery_datetime'>>;
  bakeryId: string;
  dayKey: string;
  dailyCapacity: number;
  blockedDates: ReadonlyArray<string>;
}): { allowed: boolean; used: number; remaining: number; isBlocked: boolean } {
  const isBlocked = params.blockedDates.includes(params.dayKey);
  const used = countDailyCapacityUsage(params.orders, params.bakeryId, params.dayKey);
  const remaining = Math.max(0, params.dailyCapacity - used);
  return {
    allowed: !isBlocked && used < params.dailyCapacity,
    used,
    remaining,
    isBlocked,
  };
}

/**
 * Determina qué campos específicos deben habilitarse para edición parcial
 * cuando un pedido está en `OBSERVADO_CLIENTE`.
 */
export function resolveObservedEditableFields(
  warnings: ReadonlyArray<QuoteWarning>,
  auditLogs: ReadonlyArray<Pick<OrderAuditLog, 'action' | 'diff_json' | 'created_at'>>
): EditableOrderField[] {
  const fields = new Set<EditableOrderField>();

  // 1. Campos explícitos elegidos por el encargado en el último MARKED_OBSERVED
  const latestObservedLog = [...auditLogs]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .find((log) => log.action === 'MARKED_OBSERVED');

  const rawObserved = latestObservedLog?.diff_json?.observed_fields;
  if (Array.isArray(rawObserved)) {
    for (const item of rawObserved) {
      if (isEditableField(item)) {
        fields.add(item);
      }
    }
  }

  // 2. Fallback automático desde filter_warnings del primer filtro
  if (fields.size === 0) {
    for (const warning of warnings) {
      if (warning.field === 'reference_image') {
        fields.add('reference_image');
        fields.add('coverage_type');
      } else if (warning.field === 'lbs') {
        fields.add('lbs');
      } else if (warning.field === 'requested_portions') {
        fields.add('requested_portions');
        fields.add('lbs');
      } else if (warning.field === 'delivery_datetime') {
        fields.add('delivery_datetime');
      }
    }
  }

  // Si no hubo warning ni campo explícito, permitir confirmar acabado / referencia
  if (fields.size === 0) {
    fields.add('reference_image');
    fields.add('coverage_type');
  }

  return Array.from(fields);
}

function isEditableField(value: unknown): value is EditableOrderField {
  return (
    value === 'coverage_type' ||
    value === 'lbs' ||
    value === 'requested_portions' ||
    value === 'delivery_datetime' ||
    value === 'reference_image' ||
    value === 'dedication_text' ||
    value === 'allergies'
  );
}

/**
 * Etiquetas claras para los campos corregibles por el cliente en OBSERVADO_CLIENTE.
 */
export const OBSERVED_FIELD_LABELS: Record<EditableOrderField, string> = {
  coverage_type: 'Tipo de cobertura',
  lbs: 'Peso en libras (lb)',
  requested_portions: 'Número de porciones',
  delivery_datetime: 'Fecha y hora de entrega',
  reference_image: 'Confirmación de foto / acabado',
  dedication_text: 'Texto de dedicatoria',
  allergies: 'Alergias o restricciones',
};

export interface AdminActionValidationResult {
  ok: boolean;
  error?: string;
}

/**
 * Regla de negocio: `ESCALADO_MANUAL` exige SIEMPRE un motivo obligatorio.
 */
export function validateManualOverrideReason(
  reason: string | undefined | null
): AdminActionValidationResult {
  const trimmed = (reason ?? '').trim();
  if (trimmed.length < 5) {
    return {
      ok: false,
      error: 'Debes indicar un motivo obligatorio (mínimo 5 caracteres) para escalar manualmente el pedido.',
    };
  }
  return { ok: true };
}

/**
 * Regla de blindaje financiero: solo roles `owner` o `advisor` pueden aprobar
 * anticipo y pasar a `CONFIRMADO_AGENDA`. El `baker` solo opera `/taller`.
 */
export function canManageOrders(role: UserRole): boolean {
  return role === 'owner' || role === 'advisor';
}

/**
 * Indica si un pedido ya está confirmado (o en producción) y por tanto
 * cualquier modificación incrementa `version` y audita el cambio.
 */
export function isPostConfirmationStatus(status: OrderStatus): boolean {
  return (
    status === 'CONFIRMADO_AGENDA' ||
    status === 'EN_HORNO' ||
    status === 'DECORANDO' ||
    status === 'LISTO_PARA_ENTREGA' ||
    status === 'ENTREGADO'
  );
}

/**
 * Determina si se puede aprobar el comprobante de anticipo.
 */
export function validatePaymentApproval(params: {
  order: Pick<CustomOrder, 'status' | 'payment_receipt_url' | 'deposit_required' | 'delivery_datetime' | 'bakery_id'>;
  orders: ReadonlyArray<Pick<CustomOrder, 'bakery_id' | 'status' | 'delivery_datetime'>>;
  dailyCapacity: number;
  blockedDates: ReadonlyArray<string>;
  amountPaid: number;
}): AdminActionValidationResult & { dayKey?: string; remainingAfter?: number } {
  if (
    params.order.status !== 'VALIDANDO_PAGO' &&
    params.order.status !== 'ESPERANDO_ANTICIPO'
  ) {
    return {
      ok: false,
      error: 'Solo se puede aprobar anticipo en pedidos en ESPERANDO_ANTICIPO o VALIDANDO_PAGO.',
    };
  }

  if (!Number.isFinite(params.amountPaid) || params.amountPaid <= 0) {
    return {
      ok: false,
      error: 'El monto del anticipo aprobado debe ser mayor a cero.',
    };
  }

  const dayKey = toDayKey(params.order.delivery_datetime);
  const cap = hasCapacityForDay({
    orders: params.orders,
    bakeryId: params.order.bakery_id,
    dayKey,
    dailyCapacity: params.dailyCapacity,
    blockedDates: params.blockedDates,
  });

  if (cap.isBlocked) {
    return {
      ok: false,
      error: `La fecha ${dayKey} está bloqueada en la agenda. Desbloquéala o archiva el pedido como ARCHIVADO_SIN_CUPO.`,
    };
  }

  if (!cap.allowed) {
    return {
      ok: false,
      error: `No hay cupo disponible el ${dayKey} (${cap.used}/${params.dailyCapacity} confirmados). Libera un cupo o marca ARCHIVADO_SIN_CUPO.`,
    };
  }

  return {
    ok: true,
    dayKey,
    remainingAfter: Math.max(0, cap.remaining - 1),
  };
}
