import type {
  AddonPricingType,
  AddonSnapshotItem,
  BakeryPricingRule,
  CoverageType,
  MoistureLevel,
  OrderStatus,
  QuoteWarning,
  TierSnapshotItem,
} from '../types/database.ts';

export interface QuoteAddonInput {
  id: string;
  name: string;
  pricing_type: AddonPricingType;
  price: number;
  quantity?: number;
}

export interface QuoteRules {
  coverageType: CoverageType;
  pricePerLb: number;
  minLbs: number;
  portionsPerLb: number;
  minLeadHours: number;
  rushFee: number;
  depositPercentage: number;
}

export interface QuoteInput {
  coverage: CoverageType;
  lbs: number;
  /** Lista opcional de libras por piso (Piso 1 base -> Piso N superior). */
  tiers?: number[];
  /** Nivel de humedad del bizcocho (dry | semi_soaked | soaked). */
  moistureLevel?: MoistureLevel;
  requestedPortions: number;
  /** Fecha/hora de entrega en ISO-8601 o Date. */
  deliveryDateTime: string | Date;
  /** Extras seleccionados (con cantidad opcional para per_unit). */
  addons: QuoteAddonInput[];
  hasReferenceImage: boolean;
  suspectedFondantImage: boolean;
  mismatchAcknowledged: boolean;
  /** Reloj de referencia inyectable para pruebas deterministas. */
  now?: string | Date;
}

export interface QuoteEvaluationResult {
  effectiveLbs: number;
  tiersSnapshot: TierSnapshotItem[];
  moistureLevel: MoistureLevel;
  baseTotal: number;
  addonsTotal: number;
  addonsSnapshot: AddonSnapshotItem[];
  appliedRushFee: number;
  calculatedTotal: number;
  depositPercentage: number;
  depositRequired: number;
  remainingBalance: number;
  maxRecommendedPortions: number;
  hoursUntilDelivery: number;
  isRushOrder: boolean;
  warnings: QuoteWarning[];
  requiresReview: boolean;
  recommendedStatus: Extract<OrderStatus, 'REVISION_ENCARGADO' | 'ESPERANDO_ANTICIPO'>;
}

/**
 * Valida la regla estructural multipiso:
 * - Entre 1 y 5 pisos.
 * - Cada piso > 0 lb.
 * - Ningún piso superior puede pesar más que el inmediatamente inferior.
 */
export function validateTierStructure(tiers: ReadonlyArray<number>): {
  ok: boolean;
  totalLbs: number;
  snapshot: TierSnapshotItem[];
  error?: string;
} {
  if (tiers.length === 0 || tiers.length > 5) {
    return {
      ok: false,
      totalLbs: 0,
      snapshot: [],
      error: 'El número de pisos debe estar entre 1 y 5.',
    };
  }

  const snapshot: TierSnapshotItem[] = [];
  let totalLbs = 0;

  for (let i = 0; i < tiers.length; i += 1) {
    const weight = Number(tiers[i]);
    if (!Number.isFinite(weight) || weight <= 0) {
      return {
        ok: false,
        totalLbs: 0,
        snapshot: [],
        error: `El piso ${i + 1} debe tener un peso válido mayor a 0 lb.`,
      };
    }
    if (i > 0 && weight > Number(tiers[i - 1])) {
      return {
        ok: false,
        totalLbs: 0,
        snapshot: [],
        error: `Estructura inválida: el piso ${i + 1} (${weight} lb) no puede pesar más que el piso ${i} (${tiers[i - 1]} lb).`,
      };
    }
    snapshot.push({ tier: i + 1, lbs: roundMoney(weight) });
    totalLbs += weight;
  }

  return {
    ok: true,
    totalLbs: roundMoney(totalLbs),
    snapshot,
  };
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Convierte una fila de `bakery_pricing_rules` (snake_case) al contrato del motor.
 */
export function pricingRuleToQuoteRules(rule: BakeryPricingRule): QuoteRules {
  return {
    coverageType: rule.coverage_type,
    pricePerLb: Number(rule.price_per_lb),
    minLbs: Number(rule.min_lbs),
    portionsPerLb: Number(rule.portions_per_lb),
    minLeadHours: Number(rule.min_lead_hours),
    rushFee: Number(rule.rush_fee),
    depositPercentage: Number(rule.deposit_percentage),
  };
}

/**
 * Motor determinista de cotización y primer filtro (sin IA generativa).
 *
 * Fallo seguro: las advertencias NO bloquean el envío; agregan motivos a
 * `warnings[]` y recomiendan el estado `REVISION_ENCARGADO`.
 */
export function evaluateOrderQuote(
  input: QuoteInput,
  rules: QuoteRules
): QuoteEvaluationResult {
  const moistureLevel: MoistureLevel = input.moistureLevel ?? 'dry';
  const rawTiers =
    input.tiers && input.tiers.length > 0
      ? input.tiers
      : [Number.isFinite(input.lbs) && input.lbs > 0 ? input.lbs : 0];

  const tierCheck = validateTierStructure(rawTiers);
  const tiersSnapshot: TierSnapshotItem[] =
    rawTiers.length > 0
      ? rawTiers.map((w, idx) => ({
          tier: idx + 1,
          lbs: Number.isFinite(Number(w)) && Number(w) > 0 ? roundMoney(Number(w)) : 0,
        }))
      : [];

  const sumOfTiers = tiersSnapshot.reduce((acc, t) => acc + t.lbs, 0);
  const safeLbs =
    input.tiers && input.tiers.length > 0
      ? roundMoney(sumOfTiers)
      : Number.isFinite(input.lbs) && input.lbs > 0
        ? input.lbs
        : 0;

  const safePortions =
    Number.isFinite(input.requestedPortions) && input.requestedPortions > 0
      ? Math.floor(input.requestedPortions)
      : 0;

  const baseTotal = roundMoney(safeLbs * rules.pricePerLb);

  const addonsSnapshot: AddonSnapshotItem[] = input.addons.map((addon) => {
    const unitPrice = Number(addon.price);
    const rawQty = addon.pricing_type === 'per_unit' ? addon.quantity ?? 1 : 1;
    const quantity =
      addon.pricing_type === 'per_unit'
        ? Math.max(1, Math.floor(Number.isFinite(rawQty) ? rawQty : 1))
        : 1;

    let lineTotal = 0;
    if (addon.pricing_type === 'flat') {
      lineTotal = unitPrice;
    } else if (addon.pricing_type === 'per_lb') {
      lineTotal = unitPrice * safeLbs;
    } else if (addon.pricing_type === 'per_unit') {
      lineTotal = unitPrice * quantity;
    }

    return {
      addon_id: addon.id,
      name: addon.name,
      pricing_type: addon.pricing_type,
      unit_price: roundMoney(unitPrice),
      quantity,
      line_total: roundMoney(lineTotal),
    };
  });

  const addonsTotal = roundMoney(
    addonsSnapshot.reduce((acc, item) => acc + item.line_total, 0)
  );

  const nowDate = input.now ? new Date(input.now) : new Date();
  const deliveryDate = new Date(input.deliveryDateTime);
  const hasValidDeliveryDate =
    !Number.isNaN(deliveryDate.getTime()) && !Number.isNaN(nowDate.getTime());

  const hoursUntilDelivery = hasValidDeliveryDate
    ? roundMoney((deliveryDate.getTime() - nowDate.getTime()) / (1000 * 60 * 60))
    : Number.NaN;

  const isRushOrder =
    hasValidDeliveryDate && hoursUntilDelivery < rules.minLeadHours;

  const appliedRushFee = isRushOrder ? roundMoney(rules.rushFee) : 0;
  const calculatedTotal = roundMoney(baseTotal + addonsTotal + appliedRushFee);
  const depositRequired = Math.round(
    calculatedTotal * (rules.depositPercentage / 100)
  );
  const remainingBalance = roundMoney(calculatedTotal - depositRequired);
  const maxRecommendedPortions = Math.floor(safeLbs * rules.portionsPerLb);

  const warnings: QuoteWarning[] = [];

  // Regla 1: peso por debajo del mínimo para la cobertura seleccionada
  if (safeLbs < rules.minLbs) {
    warnings.push({
      code: 'BELOW_MIN_LBS',
      severity: 'warning',
      field: 'lbs',
      message: `El peso solicitado (${safeLbs} lb) es menor al mínimo recomendado de ${rules.minLbs} lb para esta cobertura.`,
    });
  }

  // Regla 2: más porciones de las que rinde el peso solicitado
  if (safePortions > safeLbs * rules.portionsPerLb) {
    warnings.push({
      code: 'PORTIONS_EXCEED_CAPACITY',
      severity: 'warning',
      field: 'requested_portions',
      message: `Solicitas ${safePortions} porciones, pero ${safeLbs} lb rinden hasta ${maxRecommendedPortions} porciones (${rules.portionsPerLb} por lb).`,
    });
  }

  // Regla 3: fecha urgente o inválida
  if (!hasValidDeliveryDate) {
    warnings.push({
      code: 'INVALID_DELIVERY_DATE',
      severity: 'critical',
      field: 'delivery_datetime',
      message:
        'La fecha u hora de entrega no es válida. El encargado confirmará disponibilidad.',
    });
  } else if (hoursUntilDelivery < rules.minLeadHours) {
    const roundedHours = Math.max(0, Math.round(hoursUntilDelivery));
    warnings.push({
      code: 'RUSH_ORDER_LEAD_TIME',
      severity: 'warning',
      field: 'delivery_datetime',
      message: `Pedido urgente (${roundedHours} h de anticipación vs. mínimo ${rules.minLeadHours} h). Se aplica recargo de urgencia y requiere confirmación de horno.`,
    });
  }

  // Regla 4: candado visual crema vs. pastillaje sin confirmación del cliente
  if (
    input.hasReferenceImage &&
    input.coverage === 'cream' &&
    input.suspectedFondantImage &&
    !input.mismatchAcknowledged
  ) {
    warnings.push({
      code: 'CREAM_VS_FONDANT_MISMATCH',
      severity: 'critical',
      field: 'reference_image',
      message:
        'Posible diferencia crema vs. pastillaje: la foto sugiere fondant y aún no se confirmó que el acabado final será en crema.',
    });
  }

  // Regla 5: validación estructural de pisos (superior <= inferior, 1..5 pisos)
  if (input.tiers && input.tiers.length > 0 && !tierCheck.ok && tierCheck.error) {
    warnings.push({
      code: 'INVALID_TIER_STRUCTURE',
      severity: 'critical',
      field: 'tiers_snapshot',
      message: tierCheck.error,
    });
  }

  // Regla 6: candado de bizcocho remojado / semirremojado (máximo 2 pisos)
  if (
    (moistureLevel === 'semi_soaked' || moistureLevel === 'soaked') &&
    tiersSnapshot.length > 2
  ) {
    warnings.push({
      code: 'MOISTURE_EXCEEDS_MAX_TIERS',
      severity: 'critical',
      field: 'moisture_level',
      message: `Un bizcocho ${moistureLevel === 'soaked' ? 'remojado' : 'semirremojado'} soporta máximo 2 pisos por seguridad estructural (solicitaste ${tiersSnapshot.length}).`,
    });
  }

  const requiresReview = warnings.length > 0;
  const recommendedStatus = requiresReview
    ? 'REVISION_ENCARGADO'
    : 'ESPERANDO_ANTICIPO';

  return {
    effectiveLbs: safeLbs,
    tiersSnapshot,
    moistureLevel,
    baseTotal,
    addonsTotal,
    addonsSnapshot,
    appliedRushFee,
    calculatedTotal,
    depositPercentage: rules.depositPercentage,
    depositRequired,
    remainingBalance,
    maxRecommendedPortions,
    hoursUntilDelivery,
    isRushOrder,
    warnings,
    requiresReview,
    recommendedStatus,
  };
}
