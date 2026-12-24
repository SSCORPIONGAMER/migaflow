import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateOrderQuote, type QuoteRules } from './quote-engine.ts';

const creamRules: QuoteRules = {
  coverageType: 'cream',
  pricePerLb: 65000,
  minLbs: 1,
  portionsPerLb: 12,
  minLeadHours: 48,
  rushFee: 25000,
  depositPercentage: 50,
};

const fondantRules: QuoteRules = {
  coverageType: 'fondant',
  pricePerLb: 92000,
  minLbs: 2,
  portionsPerLb: 10,
  minLeadHours: 72,
  rushFee: 40000,
  depositPercentage: 50,
};

const NOW = '2026-12-20T12:00:00.000Z';

describe('evaluateOrderQuote', () => {
  it('calcula correctamente pedido estándar sin advertencias', () => {
    const result = evaluateOrderQuote(
      {
        coverage: 'cream',
        lbs: 2,
        requestedPortions: 20,
        deliveryDateTime: '2026-12-24T12:00:00.000Z', // 96h
        addons: [
          { id: '1', name: 'Impresión comestible', pricing_type: 'flat', price: 18000 },
          { id: '2', name: 'Topper personalizado', pricing_type: 'per_unit', price: 22000, quantity: 2 },
          { id: '3', name: 'Relleno premium', pricing_type: 'per_lb', price: 15000 },
        ],
        hasReferenceImage: false,
        suspectedFondantImage: false,
        mismatchAcknowledged: false,
        now: NOW,
      },
      creamRules
    );

    // Base: 2 * 65000 = 130000
    // Addons: 18000 (flat) + 44000 (2*22000 per_unit) + 30000 (2*15000 per_lb) = 92000
    assert.equal(result.baseTotal, 130000);
    assert.equal(result.addonsTotal, 92000);
    assert.equal(result.appliedRushFee, 0);
    assert.equal(result.calculatedTotal, 222000);
    assert.equal(result.depositRequired, 111000);
    assert.equal(result.remainingBalance, 111000);
    assert.equal(result.isRushOrder, false);
    assert.equal(result.warnings.length, 0);
    assert.equal(result.requiresReview, false);
    assert.equal(result.recommendedStatus, 'ESPERANDO_ANTICIPO');
    assert.equal(result.addonsSnapshot.length, 3);
    assert.equal(result.addonsSnapshot[1].line_total, 44000);
    assert.equal(result.addonsSnapshot[2].line_total, 30000);
  });

  it('aplica recargo de urgencia y dispara REVISION_ENCARGADO si horas < minLeadHours', () => {
    const result = evaluateOrderQuote(
      {
        coverage: 'cream',
        lbs: 2,
        requestedPortions: 18,
        deliveryDateTime: '2026-12-21T12:00:00.000Z', // 24h < 48h
        addons: [],
        hasReferenceImage: false,
        suspectedFondantImage: false,
        mismatchAcknowledged: false,
        now: NOW,
      },
      creamRules
    );

    assert.equal(result.isRushOrder, true);
    assert.equal(result.appliedRushFee, 25000);
    assert.equal(result.calculatedTotal, 155000);
    assert.equal(result.depositRequired, 77500);
    assert.equal(result.recommendedStatus, 'REVISION_ENCARGADO');
    assert.ok(result.warnings.some((w) => w.code === 'RUSH_ORDER_LEAD_TIME'));
  });

  it('advierte sin bloquear cuando lbs < minLbs y porciones > lbs * portionsPerLb', () => {
    const result = evaluateOrderQuote(
      {
        coverage: 'fondant',
        lbs: 1,
        requestedPortions: 25,
        deliveryDateTime: '2026-12-26T12:00:00.000Z',
        addons: [],
        hasReferenceImage: false,
        suspectedFondantImage: false,
        mismatchAcknowledged: false,
        now: NOW,
      },
      fondantRules
    );

    assert.equal(result.recommendedStatus, 'REVISION_ENCARGADO');
    assert.ok(result.warnings.some((w) => w.code === 'BELOW_MIN_LBS'));
    assert.ok(result.warnings.some((w) => w.code === 'PORTIONS_EXCEED_CAPACITY'));
    assert.equal(result.maxRecommendedPortions, 10);
  });

  it('activa candado crema vs. pastillaje cuando falta acknowledgement', () => {
    const unacknowledged = evaluateOrderQuote(
      {
        coverage: 'cream',
        lbs: 2,
        requestedPortions: 20,
        deliveryDateTime: '2026-12-26T12:00:00.000Z',
        addons: [],
        hasReferenceImage: true,
        suspectedFondantImage: true,
        mismatchAcknowledged: false,
        now: NOW,
      },
      creamRules
    );

    assert.equal(unacknowledged.recommendedStatus, 'REVISION_ENCARGADO');
    assert.ok(
      unacknowledged.warnings.some((w) => w.code === 'CREAM_VS_FONDANT_MISMATCH')
    );

    const acknowledged = evaluateOrderQuote(
      {
        coverage: 'cream',
        lbs: 2,
        requestedPortions: 20,
        deliveryDateTime: '2026-12-26T12:00:00.000Z',
        addons: [],
        hasReferenceImage: true,
        suspectedFondantImage: true,
        mismatchAcknowledged: true,
        now: NOW,
      },
      creamRules
    );

    assert.equal(acknowledged.recommendedStatus, 'ESPERANDO_ANTICIPO');
    assert.equal(acknowledged.warnings.length, 0);
  });

  it('redondea depositRequired con Math.round para porcentajes impares', () => {
    const result = evaluateOrderQuote(
      {
        coverage: 'cream',
        lbs: 1,
        requestedPortions: 10,
        deliveryDateTime: '2026-12-26T12:00:00.000Z',
        addons: [{ id: 'a', name: 'Extra', pricing_type: 'flat', price: 3 }],
        hasReferenceImage: false,
        suspectedFondantImage: false,
        mismatchAcknowledged: false,
        now: NOW,
      },
      { ...creamRules, pricePerLb: 100, depositPercentage: 33 }
    );

    // 103 * 0.33 = 33.99 -> Math.round = 34
    assert.equal(result.calculatedTotal, 103);
    assert.equal(result.depositRequired, 34);
    assert.equal(result.remainingBalance, 69);
  });

  it('valida estructura multipiso (suma total y superior <= inferior)', () => {
    const validTiers = evaluateOrderQuote(
      {
        coverage: 'fondant',
        lbs: 0, // debe tomar suma de pisos: 3 + 2 + 1 = 6
        tiers: [3, 2, 1],
        moistureLevel: 'dry',
        requestedPortions: 55,
        deliveryDateTime: '2026-12-26T12:00:00.000Z',
        addons: [{ id: 'p', name: 'Relleno premium', pricing_type: 'per_lb', price: 15000 }],
        hasReferenceImage: false,
        suspectedFondantImage: false,
        mismatchAcknowledged: false,
        now: NOW,
      },
      fondantRules
    );

    assert.equal(validTiers.effectiveLbs, 6);
    assert.equal(validTiers.baseTotal, 6 * 92000);
    assert.equal(validTiers.addonsTotal, 6 * 15000);
    assert.equal(validTiers.tiersSnapshot.length, 3);
    assert.equal(validTiers.recommendedStatus, 'ESPERANDO_ANTICIPO');

    // Piso superior más pesado que el inferior -> INVALID_TIER_STRUCTURE
    const invalidTiers = evaluateOrderQuote(
      {
        coverage: 'fondant',
        lbs: 5,
        tiers: [2, 3],
        moistureLevel: 'dry',
        requestedPortions: 40,
        deliveryDateTime: '2026-12-26T12:00:00.000Z',
        addons: [],
        hasReferenceImage: false,
        suspectedFondantImage: false,
        mismatchAcknowledged: false,
        now: NOW,
      },
      fondantRules
    );

    assert.equal(invalidTiers.recommendedStatus, 'REVISION_ENCARGADO');
    assert.ok(
      invalidTiers.warnings.some((w) => w.code === 'INVALID_TIER_STRUCTURE')
    );
  });

  it('limita bizcochos semirremojados y remojados a máximo 2 pisos', () => {
    const semiSoakedThreeTiers = evaluateOrderQuote(
      {
        coverage: 'cream',
        lbs: 6,
        tiers: [3, 2, 1],
        moistureLevel: 'semi_soaked',
        requestedPortions: 50,
        deliveryDateTime: '2026-12-26T12:00:00.000Z',
        addons: [],
        hasReferenceImage: false,
        suspectedFondantImage: false,
        mismatchAcknowledged: false,
        now: NOW,
      },
      creamRules
    );

    assert.equal(semiSoakedThreeTiers.recommendedStatus, 'REVISION_ENCARGADO');
    assert.ok(
      semiSoakedThreeTiers.warnings.some((w) => w.code === 'MOISTURE_EXCEEDS_MAX_TIERS')
    );

    const soakedTwoTiers = evaluateOrderQuote(
      {
        coverage: 'cream',
        lbs: 4,
        tiers: [2.5, 1.5],
        moistureLevel: 'soaked',
        requestedPortions: 40,
        deliveryDateTime: '2026-12-26T12:00:00.000Z',
        addons: [],
        hasReferenceImage: false,
        suspectedFondantImage: false,
        mismatchAcknowledged: false,
        now: NOW,
      },
      creamRules
    );

    assert.equal(
      soakedTwoTiers.warnings.some((w) => w.code === 'MOISTURE_EXCEEDS_MAX_TIERS'),
      false
    );
    assert.equal(soakedTwoTiers.recommendedStatus, 'ESPERANDO_ANTICIPO');
  });
});
