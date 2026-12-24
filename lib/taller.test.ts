import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildKitchenQueue,
  canAccessKitchen,
  classifyKitchenBucket,
  getDateKeyInTimeZone,
  resolveValidTimeZone,
  toKitchenOrderDTO,
  validateKitchenTransition,
} from './taller.ts';
import type { CustomOrder } from '../types/database.ts';

const BAKERY_A = '11111111-1111-4111-8111-111111111111';
const BAKERY_B = '22222222-2222-4222-8222-222222222222';

function makeOrder(overrides: Partial<CustomOrder> = {}): CustomOrder {
  return {
    id: 'ord-1',
    bakery_id: BAKERY_A,
    order_code: 'DH-2026-0001',
    status: 'CONFIRMADO_AGENDA',
    version: 1,
    customer_name: 'Sofía Pérez',
    customer_phone: '+573001112233',
    customer_notes: 'Tonos pastel',
    coverage_type: 'cream',
    lbs: 2,
    tiers_snapshot: [{ tier: 1, lbs: 2 }],
    moisture_level: 'dry',
    requested_portions: 24,
    delivery_datetime: '2026-12-23T15:00:00.000Z',
    cake_flavor: 'Vainilla',
    filling_flavor: 'Arequipe',
    dedication_text: 'Feliz cumple',
    allergies: 'Maní',
    reference_image_url: 'https://example.com/ref.jpg',
    reference_image_path: 'path/ref.jpg',
    suspected_fondant_image: true,
    mismatch_acknowledged: true,
    intense_color_acknowledged: false,
    unit_price_per_lb: 65000,
    base_total: 130000,
    addons_snapshot: [
      {
        addon_id: 'add-1',
        name: 'Topper personalizado',
        pricing_type: 'per_unit',
        unit_price: 22000,
        quantity: 2,
        line_total: 44000,
      },
    ],
    addons_total: 44000,
    applied_rush_fee: 25000,
    calculated_total: 199000,
    deposit_percentage: 50,
    deposit_required: 99500,
    deposit_paid_amount: 99500,
    payment_receipt_url: 'https://example.com/receipt.jpg',
    filter_warnings: [],
    observation_reason: null,
    manual_override_reason: null,
    confirmed_at: '2026-12-22T12:00:00.000Z',
    created_at: '2026-12-22T10:00:00.000Z',
    updated_at: '2026-12-22T12:00:00.000Z',
    ...overrides,
  };
}

describe('taller (privacidad y transiciones)', () => {
  it('elimina por completo precios, abonos, comprobantes y teléfonos en el DTO de cocina', () => {
    const dto = toKitchenOrderDTO(makeOrder(), new Date('2026-12-23T08:00:00.000Z'));
    const raw = dto as unknown as Record<string, unknown>;

    const forbiddenKeys = [
      'calculated_total',
      'deposit_required',
      'deposit_paid_amount',
      'deposit_percentage',
      'base_total',
      'addons_total',
      'applied_rush_fee',
      'unit_price_per_lb',
      'payment_receipt_url',
      'customer_phone',
    ];

    for (const key of forbiddenKeys) {
      assert.equal(key in raw, false, `No debe existir campo sensible "${key}"`);
    }

    // Tampoco precios dentro de cada extra
    const firstAddon = dto.addons[0] as unknown as Record<string, unknown>;
    assert.equal('unit_price' in firstAddon, false);
    assert.equal('line_total' in firstAddon, false);
    assert.equal(dto.addons[0].name, 'Topper personalizado');
    assert.equal(dto.addons[0].quantity, 2);

    // Bandera de alerta crema aceptada
    assert.equal(dto.cream_accepted_notice, true);
  });

  it('filtra solo estados de producción, aísla por bakery_id y ordena por urgencia', () => {
    const now = new Date('2026-12-23T08:00:00.000Z');
    const queue = buildKitchenQueue(
      [
        makeOrder({ id: 'late', order_code: 'LATE', delivery_datetime: '2026-12-26T15:00:00.000Z', status: 'CONFIRMADO_AGENDA' }),
        makeOrder({ id: 'soon', order_code: 'SOON', delivery_datetime: '2026-12-23T12:00:00.000Z', status: 'EN_HORNO' }),
        makeOrder({ id: 'other-tenant', bakery_id: BAKERY_B, status: 'CONFIRMADO_AGENDA' }),
        makeOrder({ id: 'unpaid', status: 'VALIDANDO_PAGO' }),
        makeOrder({ id: 'review', status: 'REVISION_ENCARGADO' }),
        makeOrder({ id: 'delivered', status: 'ENTREGADO' }),
      ],
      BAKERY_A,
      now
    );

    assert.deepEqual(
      queue.map((o) => o.order_code),
      ['SOON', 'LATE']
    );
    assert.equal(queue[0].bucket, 'today');
    assert.equal(queue[1].bucket, 'upcoming');
  });

  it('clasifica today, tomorrow y upcoming sin desfase UTC en zona horaria America/Bogota', () => {
    // 22 dic 2026 23:30 -05:00 equivale a 23 dic 2026 04:30 UTC (día siguiente en UTC!)
    const nowBogotaLateNight = new Date('2026-12-22T23:30:00-05:00');
    const tz = 'America/Bogota';

    assert.equal(getDateKeyInTimeZone(nowBogotaLateNight, tz), '2026-12-22');

    // Mismo día local (22 dic 23:55 -05:00 = 23 dic 04:55 UTC)
    assert.equal(
      classifyKitchenBucket('2026-12-22T23:55:00-05:00', nowBogotaLateNight, tz),
      'today'
    );
    // Mañana local (23 dic 08:00 -05:00 = 23 dic 13:00 UTC) NO debe marcarse HOY
    assert.equal(
      classifyKitchenBucket('2026-12-23T08:00:00-05:00', nowBogotaLateNight, tz),
      'tomorrow'
    );
    // Pasado mañana local (24 dic 09:00 -05:00)
    assert.equal(
      classifyKitchenBucket('2026-12-24T09:00:00-05:00', nowBogotaLateNight, tz),
      'upcoming'
    );

    // Fallback seguro si llega una zona horaria inválida
    assert.equal(resolveValidTimeZone('Invalid/Zone'), 'America/Bogota');

    // Verifica que buildKitchenQueue alinee buckets con classifyKitchenBucket
    const queue = buildKitchenQueue(
      [
        makeOrder({ id: 'h', order_code: 'HOY', delivery_datetime: '2026-12-22T23:50:00-05:00' }),
        makeOrder({ id: 'm', order_code: 'MAN', delivery_datetime: '2026-12-23T09:00:00-05:00' }),
        makeOrder({ id: 'p', order_code: 'PRX', delivery_datetime: '2026-12-24T12:00:00-05:00' }),
      ],
      BAKERY_A,
      nowBogotaLateNight,
      new Set(),
      tz
    );

    assert.deepEqual(
      queue.map((q) => [q.order_code, q.bucket]),
      [
        ['HOY', 'today'],
        ['MAN', 'tomorrow'],
        ['PRX', 'upcoming'],
      ]
    );
  });

  it('valida estrictamente las transiciones de 1 toque en taller', () => {
    assert.deepEqual(validateKitchenTransition('CONFIRMADO_AGENDA', 'EN_HORNO'), {
      ok: true,
      nextStatus: 'EN_HORNO',
    });
    assert.deepEqual(validateKitchenTransition('EN_HORNO', 'DECORANDO'), {
      ok: true,
      nextStatus: 'DECORANDO',
    });
    assert.deepEqual(validateKitchenTransition('DECORANDO', 'LISTO_PARA_ENTREGA'), {
      ok: true,
      nextStatus: 'LISTO_PARA_ENTREGA',
    });

    // Rechaza saltos o estados no confirmados
    assert.equal(validateKitchenTransition('CONFIRMADO_AGENDA', 'LISTO_PARA_ENTREGA').ok, false);
    assert.equal(validateKitchenTransition('VALIDANDO_PAGO', 'EN_HORNO').ok, false);
    assert.equal(validateKitchenTransition('LISTO_PARA_ENTREGA', 'ENTREGADO').ok, false);
  });

  it('permite acceso a /taller a owner, advisor y baker', () => {
    assert.equal(canAccessKitchen('owner'), true);
    assert.equal(canAccessKitchen('advisor'), true);
    assert.equal(canAccessKitchen('baker'), true);
  });
});
