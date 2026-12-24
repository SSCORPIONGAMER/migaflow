import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  countDailyCapacityUsage,
  hasCapacityForDay,
  resolveObservedEditableFields,
  validateManualOverrideReason,
  validatePaymentApproval,
} from './order-state-machine.ts';

describe('order-state-machine', () => {
  const BAKERY_A = '11111111-1111-4111-8111-111111111111';
  const BAKERY_B = '99999999-9999-4999-8999-999999999999';

  it('solo descuenta cupo diario de estados de producción y aísla por bakery_id', () => {
    const orders = [
      { bakery_id: BAKERY_A, status: 'CONFIRMADO_AGENDA' as const, delivery_datetime: '2026-12-28T15:00:00Z' },
      { bakery_id: BAKERY_A, status: 'EN_HORNO' as const, delivery_datetime: '2026-12-28T16:00:00Z' },
      { bakery_id: BAKERY_A, status: 'VALIDANDO_PAGO' as const, delivery_datetime: '2026-12-28T17:00:00Z' },
      { bakery_id: BAKERY_A, status: 'REVISION_ENCARGADO' as const, delivery_datetime: '2026-12-28T18:00:00Z' },
      { bakery_id: BAKERY_A, status: 'ESPERANDO_ANTICIPO' as const, delivery_datetime: '2026-12-28T18:00:00Z' },
      { bakery_id: BAKERY_B, status: 'CONFIRMADO_AGENDA' as const, delivery_datetime: '2026-12-28T15:00:00Z' },
    ];

    assert.equal(countDailyCapacityUsage(orders, BAKERY_A, '2026-12-28'), 2);
    assert.equal(countDailyCapacityUsage(orders, BAKERY_B, '2026-12-28'), 1);

    const cap = hasCapacityForDay({
      orders,
      bakeryId: BAKERY_A,
      dayKey: '2026-12-28',
      dailyCapacity: 3,
      blockedDates: [],
    });
    assert.equal(cap.allowed, true);
    assert.equal(cap.used, 2);
    assert.equal(cap.remaining, 1);
  });

  it('bloquea aprobación de anticipo si el día está lleno o bloqueado', () => {
    const orders = [
      { bakery_id: BAKERY_A, status: 'CONFIRMADO_AGENDA' as const, delivery_datetime: '2026-12-28T15:00:00Z' },
      { bakery_id: BAKERY_A, status: 'DECORANDO' as const, delivery_datetime: '2026-12-28T16:00:00Z' },
    ];

    const fullDay = validatePaymentApproval({
      order: {
        bakery_id: BAKERY_A,
        status: 'VALIDANDO_PAGO',
        payment_receipt_url: 'https://example.com/rec.png',
        deposit_required: 50000,
        delivery_datetime: '2026-12-28T18:00:00Z',
      },
      orders,
      dailyCapacity: 2,
      blockedDates: [],
      amountPaid: 50000,
    });
    assert.equal(fullDay.ok, false);
    assert.ok(fullDay.error?.includes('No hay cupo'));

    const blockedDay = validatePaymentApproval({
      order: {
        bakery_id: BAKERY_A,
        status: 'VALIDANDO_PAGO',
        payment_receipt_url: 'https://example.com/rec.png',
        deposit_required: 50000,
        delivery_datetime: '2026-12-25T15:00:00Z',
      },
      orders,
      dailyCapacity: 6,
      blockedDates: ['2026-12-25'],
      amountPaid: 50000,
    });
    assert.equal(blockedDay.ok, false);
    assert.ok(blockedDay.error?.includes('bloqueada'));
  });

  it('exige motivo obligatorio para ESCALADO_MANUAL', () => {
    assert.equal(validateManualOverrideReason('').ok, false);
    assert.equal(validateManualOverrideReason('   ').ok, false);
    assert.equal(validateManualOverrideReason('ok').ok, false);
    assert.equal(
      validateManualOverrideReason('Cliente VIP aprobado por gerencia').ok,
      true
    );
  });

  it('resuelve solo los campos observados desde auditoría o warnings', () => {
    const fromAudit = resolveObservedEditableFields(
      [],
      [
        {
          action: 'MARKED_OBSERVED',
          created_at: '2026-12-22T12:00:00Z',
          diff_json: { observed_fields: ['lbs', 'requested_portions'] },
        },
      ]
    );
    assert.deepEqual(fromAudit, ['lbs', 'requested_portions']);

    const fromWarnings = resolveObservedEditableFields(
      [
        {
          code: 'CREAM_VS_FONDANT_MISMATCH',
          severity: 'critical',
          field: 'reference_image',
          message: 'Confirma acabado',
        },
      ],
      []
    );
    assert.deepEqual(fromWarnings, ['reference_image', 'coverage_type']);
  });
});
