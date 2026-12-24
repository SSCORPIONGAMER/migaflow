import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildObservedOrderWhatsAppUrl,
  buildQuoteWhatsAppUrl,
  buildReadyOrderWhatsAppUrl,
  normalizeWhatsAppPhone,
} from './whatsapp.ts';

describe('whatsapp helper', () => {
  it('limpia caracteres no numéricos del teléfono', () => {
    assert.equal(normalizeWhatsAppPhone('+57 (300) 123-4567'), '573001234567');
  });

  it('genera link de cotización con link de seguimiento /p/[order_code]', () => {
    const url = buildQuoteWhatsAppUrl({
      phone: '+57 300 123 4567',
      baseUrl: 'https://miapp.co/',
      bakeryName: 'Dulce Horno',
      orderCode: 'DH-2026-0001',
      customerName: 'Ana',
      coverageType: 'cream',
      lbs: 2,
      deliveryDateLabel: '28 dic 2026, 15:00',
      calculatedTotal: 150000,
      depositRequired: 75000,
      status: 'ESPERANDO_ANTICIPO',
    });

    assert.ok(url.startsWith('https://wa.me/573001234567?text='));
    const decoded = decodeURIComponent(url.split('?text=')[1]);
    assert.ok(decoded.includes('DH-2026-0001'));
    assert.ok(decoded.includes('https://miapp.co/p/DH-2026-0001'));
    assert.ok(decoded.includes('Crema'));
  });

  it('genera link para OBSERVADO_CLIENTE con motivo y enlace de corrección', () => {
    const url = buildObservedOrderWhatsAppUrl({
      phone: '573119998877',
      baseUrl: 'https://miapp.co',
      bakeryName: 'Dulce Horno',
      orderCode: 'DH-2026-0002',
      customerName: 'Carlos',
      reason: 'La foto muestra figuras 3D de pastillaje; confirma si deseas cambiar cobertura.',
    });

    const decoded = decodeURIComponent(url.split('?text=')[1]);
    assert.ok(decoded.includes('DH-2026-0002'));
    assert.ok(decoded.includes('figuras 3D de pastillaje'));
    assert.ok(decoded.includes('https://miapp.co/p/DH-2026-0002'));
  });

  it('genera link para LISTO_PARA_ENTREGA recordando saldo pendiente', () => {
    const url = buildReadyOrderWhatsAppUrl({
      phone: '573119998877',
      baseUrl: 'https://miapp.co',
      bakeryName: 'Dulce Horno',
      orderCode: 'DH-2026-0003',
      customerName: 'Lucía',
      remainingBalance: 75000,
    });

    const decoded = decodeURIComponent(url.split('?text=')[1]);
    assert.ok(decoded.includes('LISTA PARA ENTREGA'));
    assert.ok(decoded.includes('Saldo pendiente al entregar'));
    assert.ok(decoded.includes('75'));
  });
});
