import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  DEMO_ADDONS,
  DEMO_BAKERY,
  DEMO_BAKERY_ID,
  DEMO_PRICING_RULES,
} from './demo-data';
import type {
  Bakery,
  BakeryPricingRule,
  CustomOrder,
  OrderAddon,
  OrderAuditLog,
} from '@/types/database';

interface DemoStoreState {
  bakeries: Bakery[];
  pricingRules: BakeryPricingRule[];
  addons: OrderAddon[];
  orders: CustomOrder[];
  auditLogs: OrderAuditLog[];
}

const STORE_DIR = path.join(process.cwd(), '.demo-data');
const STORE_FILE = path.join(STORE_DIR, 'store.json');

const SAMPLE_REFERENCE_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="420" viewBox="0 0 600 420">
      <rect width="600" height="420" fill="#FAF5EE"/>
      <rect x="170" y="180" width="260" height="150" rx="4" fill="#FDE68A" stroke="#92400E" stroke-width="5"/>
      <rect x="215" y="105" width="170" height="75" rx="4" fill="#FFFBEB" stroke="#92400E" stroke-width="5"/>
      <circle cx="300" cy="86" r="18" fill="#B45309"/>
      <text x="300" y="378" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="bold" fill="#78350F">Foto de referencia demo (bordes rígidos / 3D)</text>
    </svg>`
  );

const SAMPLE_RECEIPT_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="540" viewBox="0 0 460 540">
      <rect width="460" height="540" fill="#F8FAFC"/>
      <rect x="28" y="28" width="404" height="484" rx="18" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2"/>
      <rect x="28" y="28" width="404" height="74" rx="18" fill="#059669"/>
      <text x="230" y="72" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="bold" fill="#FFFFFF">COMPROBANTE DEMO</text>
      <text x="58" y="155" font-family="sans-serif" font-size="15" fill="#475569">Banco destino: Bancolombia Ahorros</text>
      <text x="58" y="190" font-family="sans-serif" font-size="15" fill="#475569">Referencia: #DH-2026-PAY1</text>
      <text x="58" y="240" font-family="sans-serif" font-size="16" font-weight="bold" fill="#0F172A">Valor transferido:</text>
      <text x="58" y="286" font-family="sans-serif" font-size="38" font-weight="bold" fill="#047857">$ 87.000 COP</text>
      <line x1="58" y1="326" x2="402" y2="326" stroke="#E2E8F0" stroke-width="2"/>
      <text x="58" y="370" font-family="sans-serif" font-size="14" fill="#64748B">Titular: Camila Torres</text>
      <text x="58" y="400" font-family="sans-serif" font-size="14" fill="#64748B">Estado: Transferencia exitosa</text>
      <text x="58" y="430" font-family="sans-serif" font-size="14" fill="#64748B">CUS: 9482716305</text>
    </svg>`
  );

function buildFutureIso(daysAhead: number, hour = 14, minute = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

function createInitialDemoState(): DemoStoreState {
  const now = new Date().toISOString();
  const revId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01';
  const obsId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02';
  const payId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa03';
  const cnfId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa04';
  const hoyId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa05';
  const manId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa06';

  const nowLocal = new Date();
  const todayLater = new Date(
    nowLocal.getFullYear(),
    nowLocal.getMonth(),
    nowLocal.getDate(),
    Math.min(22, Math.max(nowLocal.getHours() + 3, 10)),
    0,
    0,
    0
  );
  const tomorrowMid = new Date(
    nowLocal.getFullYear(),
    nowLocal.getMonth(),
    nowLocal.getDate() + 1,
    14,
    30,
    0,
    0
  );

  const orders: CustomOrder[] = [
    {
      id: revId,
      bakery_id: DEMO_BAKERY_ID,
      order_code: 'DH-2026-REV1',
      status: 'REVISION_ENCARGADO',
      version: 1,
      customer_name: 'Valentina Pardo',
      customer_phone: '573104558899',
      customer_notes: 'Colores lavanda y dorado suave.',
      coverage_type: 'cream',
      lbs: 1,
      tiers_snapshot: [{ tier: 1, lbs: 1 }],
      moisture_level: 'dry',
      requested_portions: 22,
      delivery_datetime: buildFutureIso(4, 16),
      cake_flavor: 'Vainilla francesa',
      filling_flavor: 'Arequipe / Dulce de leche',
      dedication_text: 'Feliz cumple Sofi',
      allergies: 'Frutos secos / Nueces',
      reference_image_url: SAMPLE_REFERENCE_SVG,
      reference_image_path: `${DEMO_BAKERY_ID}/mock/rev1.svg`,
      suspected_fondant_image: true,
      mismatch_acknowledged: false,
      intense_color_acknowledged: true,
      unit_price_per_lb: 65000,
      base_total: 65000,
      addons_snapshot: [
        {
          addon_id: '33333333-3333-4333-8333-333333333302',
          name: 'Topper personalizado',
          pricing_type: 'per_unit',
          unit_price: 22000,
          quantity: 1,
          line_total: 22000,
        },
      ],
      addons_total: 22000,
      applied_rush_fee: 0,
      calculated_total: 87000,
      deposit_percentage: 50,
      deposit_required: 43500,
      deposit_paid_amount: 0,
      payment_receipt_url: null,
      filter_warnings: [
        {
          code: 'PORTIONS_EXCEED_CAPACITY',
          severity: 'warning',
          field: 'requested_portions',
          message:
            'Solicitas 22 porciones, pero 1 lb rinde hasta 12 porciones (12 por lb).',
        },
        {
          code: 'CREAM_VS_FONDANT_MISMATCH',
          severity: 'critical',
          field: 'reference_image',
          message:
            'Posible diferencia crema vs. pastillaje: la foto sugiere fondant y aún no se confirmó que el acabado final será en crema.',
        },
      ],
      observation_reason: null,
      manual_override_reason: null,
      confirmed_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: obsId,
      bakery_id: DEMO_BAKERY_ID,
      order_code: 'DH-2026-OBS1',
      status: 'OBSERVADO_CLIENTE',
      version: 1,
      customer_name: 'Julián Herrera',
      customer_phone: '573207771122',
      customer_notes: 'Torta temática de dinosaurios para fiesta infantil.',
      coverage_type: 'cream',
      lbs: 2,
      tiers_snapshot: [{ tier: 1, lbs: 2 }],
      moisture_level: 'dry',
      requested_portions: 24,
      delivery_datetime: buildFutureIso(5, 14),
      cake_flavor: 'Chocolate húmedo',
      filling_flavor: 'Ganache de chocolate',
      dedication_text: 'Tomás 5 años',
      allergies: null,
      reference_image_url: SAMPLE_REFERENCE_SVG,
      reference_image_path: `${DEMO_BAKERY_ID}/mock/obs1.svg`,
      suspected_fondant_image: true,
      mismatch_acknowledged: false,
      intense_color_acknowledged: false,
      unit_price_per_lb: 65000,
      base_total: 130000,
      addons_snapshot: [],
      addons_total: 0,
      applied_rush_fee: 0,
      calculated_total: 130000,
      deposit_percentage: 50,
      deposit_required: 65000,
      deposit_paid_amount: 0,
      payment_receipt_url: null,
      filter_warnings: [
        {
          code: 'CREAM_VS_FONDANT_MISMATCH',
          severity: 'critical',
          field: 'reference_image',
          message:
            'La foto muestra bordes lisos rígidos de pastillaje, pero elegiste cobertura crema.',
        },
      ],
      observation_reason:
        'Tu foto de dinosaurios tiene bordes y figuras rígidas en pastillaje. Confirma si deseas cambiar a Pastillaje / Fondant o si aceptas acabado adaptado en crema.',
      manual_override_reason: null,
      confirmed_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: payId,
      bakery_id: DEMO_BAKERY_ID,
      order_code: 'DH-2026-PAY1',
      status: 'VALIDANDO_PAGO',
      version: 1,
      customer_name: 'Camila Torres',
      customer_phone: '573153334455',
      customer_notes: 'Recoge su esposo después de las 3 p.m.',
      coverage_type: 'cream',
      lbs: 2,
      tiers_snapshot: [{ tier: 1, lbs: 2 }],
      moisture_level: 'dry',
      requested_portions: 20,
      delivery_datetime: buildFutureIso(3, 15),
      cake_flavor: 'Red velvet',
      filling_flavor: 'Crema de queso',
      dedication_text: 'Aniversario #5',
      allergies: null,
      reference_image_url: null,
      reference_image_path: null,
      suspected_fondant_image: false,
      mismatch_acknowledged: false,
      intense_color_acknowledged: false,
      unit_price_per_lb: 65000,
      base_total: 130000,
      addons_snapshot: [
        {
          addon_id: '33333333-3333-4333-8333-333333333302',
          name: 'Topper personalizado',
          pricing_type: 'per_unit',
          unit_price: 22000,
          quantity: 2,
          line_total: 44000,
        },
      ],
      addons_total: 44000,
      applied_rush_fee: 0,
      calculated_total: 174000,
      deposit_percentage: 50,
      deposit_required: 87000,
      deposit_paid_amount: 0,
      payment_receipt_url: SAMPLE_RECEIPT_SVG,
      filter_warnings: [],
      observation_reason: null,
      manual_override_reason: null,
      confirmed_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: cnfId,
      bakery_id: DEMO_BAKERY_ID,
      order_code: 'DH-2026-CNF1',
      status: 'CONFIRMADO_AGENDA',
      version: 1,
      customer_name: 'Mariana Salazar',
      customer_phone: '573018889900',
      customer_notes: 'Tonos terracota y perlas doradas.',
      coverage_type: 'fondant',
      lbs: 3,
      tiers_snapshot: [
        { tier: 1, lbs: 2 },
        { tier: 2, lbs: 1 },
      ],
      moisture_level: 'dry',
      requested_portions: 30,
      delivery_datetime: buildFutureIso(3, 17),
      cake_flavor: 'Naranja con amapola',
      filling_flavor: 'Mermelada de frutos rojos',
      dedication_text: 'Bautizo Luciana',
      allergies: 'Sin gluten / Trigo',
      reference_image_url: SAMPLE_REFERENCE_SVG,
      reference_image_path: `${DEMO_BAKERY_ID}/mock/cnf1.svg`,
      suspected_fondant_image: true,
      mismatch_acknowledged: true,
      intense_color_acknowledged: false,
      unit_price_per_lb: 92000,
      base_total: 276000,
      addons_snapshot: [
        {
          addon_id: '33333333-3333-4333-8333-333333333304',
          name: 'Piso adicional',
          pricing_type: 'flat',
          unit_price: 65000,
          quantity: 1,
          line_total: 65000,
        },
      ],
      addons_total: 65000,
      applied_rush_fee: 0,
      calculated_total: 341000,
      deposit_percentage: 50,
      deposit_required: 170500,
      deposit_paid_amount: 170500,
      payment_receipt_url: SAMPLE_RECEIPT_SVG,
      filter_warnings: [],
      observation_reason: null,
      manual_override_reason: null,
      confirmed_at: now,
      created_at: now,
      updated_at: now,
    },
    {
      id: hoyId,
      bakery_id: DEMO_BAKERY_ID,
      order_code: 'DH-2026-HOY1',
      status: 'EN_HORNO',
      version: 2,
      customer_name: 'Sofía Castro',
      customer_phone: '573124445566',
      customer_notes: 'Espatulado suave en blanco hueso con detalles dorados.',
      coverage_type: 'cream',
      lbs: 2,
      tiers_snapshot: [{ tier: 1, lbs: 2 }],
      moisture_level: 'semi_soaked',
      requested_portions: 24,
      delivery_datetime: todayLater.toISOString(),
      cake_flavor: 'Limón y arándanos',
      filling_flavor: 'Crema de queso',
      dedication_text: 'Felices 40, Andrés',
      allergies: 'Maní',
      reference_image_url: SAMPLE_REFERENCE_SVG,
      reference_image_path: `${DEMO_BAKERY_ID}/mock/hoy1.svg`,
      suspected_fondant_image: true,
      mismatch_acknowledged: true,
      intense_color_acknowledged: true,
      unit_price_per_lb: 65000,
      base_total: 130000,
      addons_snapshot: [
        {
          addon_id: '33333333-3333-4333-8333-333333333301',
          name: 'Impresión comestible',
          pricing_type: 'flat',
          unit_price: 18000,
          quantity: 1,
          line_total: 18000,
        },
      ],
      addons_total: 18000,
      applied_rush_fee: 0,
      calculated_total: 148000,
      deposit_percentage: 50,
      deposit_required: 74000,
      deposit_paid_amount: 74000,
      payment_receipt_url: SAMPLE_RECEIPT_SVG,
      filter_warnings: [],
      observation_reason: null,
      manual_override_reason: null,
      confirmed_at: now,
      created_at: now,
      updated_at: now,
    },
    {
      id: manId,
      bakery_id: DEMO_BAKERY_ID,
      order_code: 'DH-2026-MAN1',
      status: 'DECORANDO',
      version: 1,
      customer_name: 'Elena Vargas',
      customer_phone: '573187776655',
      customer_notes: 'Frutos rojos frescos en corona superior.',
      coverage_type: 'semi_naked',
      lbs: 2,
      tiers_snapshot: [{ tier: 1, lbs: 2 }],
      moisture_level: 'soaked',
      requested_portions: 22,
      delivery_datetime: tomorrowMid.toISOString(),
      cake_flavor: 'Zanahoria especiada',
      filling_flavor: 'Crema de queso',
      dedication_text: 'Te queremos abuela',
      allergies: null,
      reference_image_url: null,
      reference_image_path: null,
      suspected_fondant_image: false,
      mismatch_acknowledged: false,
      intense_color_acknowledged: false,
      unit_price_per_lb: 60000,
      base_total: 120000,
      addons_snapshot: [
        {
          addon_id: '33333333-3333-4333-8333-333333333302',
          name: 'Topper personalizado',
          pricing_type: 'per_unit',
          unit_price: 22000,
          quantity: 1,
          line_total: 22000,
        },
        {
          addon_id: '33333333-3333-4333-8333-333333333303',
          name: 'Relleno premium',
          pricing_type: 'per_lb',
          unit_price: 15000,
          quantity: 1,
          line_total: 30000,
        },
      ],
      addons_total: 52000,
      applied_rush_fee: 0,
      calculated_total: 172000,
      deposit_percentage: 50,
      deposit_required: 86000,
      deposit_paid_amount: 86000,
      payment_receipt_url: SAMPLE_RECEIPT_SVG,
      filter_warnings: [],
      observation_reason: null,
      manual_override_reason: null,
      confirmed_at: now,
      created_at: now,
      updated_at: now,
    },
  ];

  const auditLogs: OrderAuditLog[] = [
    {
      id: randomUUID(),
      bakery_id: DEMO_BAKERY_ID,
      order_id: revId,
      order_version: 1,
      actor_user_id: null,
      actor_role: 'customer',
      action: 'ORDER_CREATED',
      previous_status: 'BORRADOR',
      new_status: 'REVISION_ENCARGADO',
      reason: 'Enviado a revisión automática por 2 advertencias del primer filtro.',
      diff_json: { calculated_total: 87000, warnings_count: 2 },
      created_at: now,
    },
    {
      id: randomUUID(),
      bakery_id: DEMO_BAKERY_ID,
      order_id: obsId,
      order_version: 1,
      actor_user_id: 'demo-owner',
      actor_role: 'owner',
      action: 'MARKED_OBSERVED',
      previous_status: 'REVISION_ENCARGADO',
      new_status: 'OBSERVADO_CLIENTE',
      reason:
        'Tu foto de dinosaurios tiene bordes y figuras rígidas en pastillaje. Confirma si deseas cambiar a Pastillaje / Fondant o si aceptas acabado adaptado en crema.',
      diff_json: { observed_fields: ['coverage_type', 'reference_image'] },
      created_at: now,
    },
    {
      id: randomUUID(),
      bakery_id: DEMO_BAKERY_ID,
      order_id: payId,
      order_version: 1,
      actor_user_id: null,
      actor_role: 'customer',
      action: 'RECEIPT_UPLOADED',
      previous_status: 'ESPERANDO_ANTICIPO',
      new_status: 'VALIDANDO_PAGO',
      reason: 'Cliente subió comprobante de transferencia desde /p/DH-2026-PAY1.',
      diff_json: null,
      created_at: now,
    },
    {
      id: randomUUID(),
      bakery_id: DEMO_BAKERY_ID,
      order_id: cnfId,
      order_version: 1,
      actor_user_id: 'demo-owner',
      actor_role: 'owner',
      action: 'PAYMENT_APPROVED_CONFIRMED',
      previous_status: 'VALIDANDO_PAGO',
      new_status: 'CONFIRMADO_AGENDA',
      reason: 'Anticipo verificado en cuenta. 1 cupo descontado del día.',
      diff_json: { deposit_paid_amount: 170500 },
      created_at: now,
    },
    {
      id: randomUUID(),
      bakery_id: DEMO_BAKERY_ID,
      order_id: hoyId,
      order_version: 2,
      actor_user_id: 'demo-owner',
      actor_role: 'owner',
      action: 'ORDER_MODIFIED_POST_CONFIRM',
      previous_status: 'CONFIRMADO_AGENDA',
      new_status: 'CONFIRMADO_AGENDA',
      reason: 'Cliente envió foto actualizada del diseño con paleta de color final.',
      diff_json: {
        version_before: 1,
        version_after: 2,
        reference_image_updated: true,
      },
      created_at: now,
    },
  ];

  return {
    bakeries: [{ ...DEMO_BAKERY }],
    pricingRules: DEMO_PRICING_RULES.map((r) => ({ ...r })),
    addons: DEMO_ADDONS.map((a) => ({ ...a })),
    orders,
    auditLogs,
  };
}

const globalForDemo = globalThis as unknown as {
  __pasteleriaDemoStore?: DemoStoreState;
};

function readFromDisk(): DemoStoreState | null {
  try {
    if (!fs.existsSync(STORE_FILE)) return null;
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    return JSON.parse(raw) as DemoStoreState;
  } catch {
    return null;
  }
}

function writeToDisk(state: DemoStoreState): void {
  try {
    if (!fs.existsSync(STORE_DIR)) {
      fs.mkdirSync(STORE_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // Si el filesystem es de solo lectura, conserva el estado en memoria.
  }
}

export function getDemoStore(): DemoStoreState {
  const fromDisk = readFromDisk();
  if (fromDisk) {
    globalForDemo.__pasteleriaDemoStore = fromDisk;
    return fromDisk;
  }
  if (!globalForDemo.__pasteleriaDemoStore) {
    globalForDemo.__pasteleriaDemoStore = createInitialDemoState();
    writeToDisk(globalForDemo.__pasteleriaDemoStore);
  }
  return globalForDemo.__pasteleriaDemoStore;
}

export function saveDemoStore(state: DemoStoreState): void {
  globalForDemo.__pasteleriaDemoStore = state;
  writeToDisk(state);
}

export function demoCreateOrder(
  draft: Omit<CustomOrder, 'id' | 'created_at' | 'updated_at'>
): { order: CustomOrder; auditLog: OrderAuditLog } {
  const store = getDemoStore();
  const now = new Date().toISOString();
  const order: CustomOrder = {
    ...draft,
    id: randomUUID(),
    created_at: now,
    updated_at: now,
  };
  const auditLog: OrderAuditLog = {
    id: randomUUID(),
    bakery_id: order.bakery_id,
    order_id: order.id,
    order_version: order.version,
    actor_user_id: null,
    actor_role: 'customer',
    action: 'ORDER_CREATED',
    previous_status: 'BORRADOR',
    new_status: order.status,
    reason:
      order.filter_warnings.length > 0
        ? 'Enviado a revisión automática por advertencias del primer filtro.'
        : 'Cotización válida lista para pago de anticipo.',
    diff_json: {
      calculated_total: order.calculated_total,
      deposit_required: order.deposit_required,
      warnings_count: order.filter_warnings.length,
    },
    created_at: now,
  };
  store.orders.unshift(order);
  store.auditLogs.unshift(auditLog);
  saveDemoStore(store);
  return { order, auditLog };
}

export function demoAppendAuditLog(
  entry: Omit<OrderAuditLog, 'id' | 'created_at'>
): OrderAuditLog {
  const store = getDemoStore();
  const log: OrderAuditLog = {
    ...entry,
    id: randomUUID(),
    created_at: new Date().toISOString(),
  };
  store.auditLogs.unshift(log);
  saveDemoStore(store);
  return log;
}
