import type { CoverageType, OrderStatus } from '../types/database.ts';
import { formatCurrency } from './format.ts';

const COVERAGE_DISPLAY: Record<CoverageType, string> = {
  cream: 'Crema',
  fondant: 'Pastillaje / Fondant',
  semi_naked: 'Semi-desnuda',
  other: 'Otro',
};

/**
 * Normaliza teléfonos a solo dígitos para URLs `https://wa.me/{phone}`.
 */
export function normalizeWhatsAppPhone(phone: string): string {
  return phone.replace(/\D/g, '');
}

/**
 * Construye una URL `wa.me` prellenada sin depender de API oficial.
 */
export function buildWhatsAppUrl(phone: string, message: string): string {
  const normalizedPhone = normalizeWhatsAppPhone(phone);
  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`;
}

function buildTrackingLink(baseUrl: string, orderCode: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `${cleanBase}/p/${encodeURIComponent(orderCode)}`;
}

export interface QuoteWhatsAppParams {
  phone: string;
  baseUrl: string;
  bakeryName: string;
  orderCode: string;
  customerName: string;
  coverageType: CoverageType;
  lbs: number;
  deliveryDateLabel: string;
  calculatedTotal: number;
  depositRequired: number;
  status: OrderStatus;
  currency?: string;
  locale?: string;
}

/**
 * Mensaje para compartir cotización inicial y link de seguimiento `/p/[order_code]`.
 */
export function buildQuoteWhatsAppUrl(params: QuoteWhatsAppParams): string {
  const currency = params.currency ?? 'COP';
  const locale = params.locale ?? 'es-CO';
  const trackingUrl = buildTrackingLink(params.baseUrl, params.orderCode);
  const statusLine =
    params.status === 'REVISION_ENCARGADO'
      ? 'Estado: En revisión del encargado (validaremos los detalles antes de solicitar el anticipo).'
      : `Estado: Esperando anticipo de ${formatCurrency(params.depositRequired, currency, locale)} para reservar agenda.`;

  const lines = [
    `Hola ${params.customerName}, gracias por cotizar con ${params.bakeryName}.`,
    `Pedido: #${params.orderCode}`,
    `Detalle: ${params.lbs} lb en ${COVERAGE_DISPLAY[params.coverageType]}`,
    `Entrega: ${params.deliveryDateLabel}`,
    `Total cotizado: ${formatCurrency(params.calculatedTotal, currency, locale)}`,
    `Anticipo requerido: ${formatCurrency(params.depositRequired, currency, locale)}`,
    statusLine,
    `Sigue tu pedido y sube tu comprobante aquí: ${trackingUrl}`,
  ];

  return buildWhatsAppUrl(params.phone, lines.join('\n'));
}

export interface ObservedOrderWhatsAppParams {
  phone: string;
  baseUrl: string;
  bakeryName: string;
  orderCode: string;
  customerName: string;
  reason: string;
}

/**
 * Mensaje para notificar una observación (`OBSERVADO_CLIENTE`) con link directo
 * para corregir sin volver a llenar todo el formulario.
 */
export function buildObservedOrderWhatsAppUrl(
  params: ObservedOrderWhatsAppParams
): string {
  const trackingUrl = buildTrackingLink(params.baseUrl, params.orderCode);
  const lines = [
    `Hola ${params.customerName}, revisamos tu pedido #${params.orderCode} en ${params.bakeryName} y necesitamos confirmar un ajuste antes de agendarlo:`,
    `Motivo: ${params.reason}`,
    `Corrige solo ese punto sin repetir todo el formulario aquí: ${trackingUrl}`,
  ];

  return buildWhatsAppUrl(params.phone, lines.join('\n'));
}

export interface ReadyOrderWhatsAppParams {
  phone: string;
  baseUrl: string;
  bakeryName: string;
  orderCode: string;
  customerName: string;
  remainingBalance: number;
  currency?: string;
  locale?: string;
}

/**
 * Mensaje para avisar que la torta está `LISTO_PARA_ENTREGA` y recordar saldo pendiente.
 */
export function buildReadyOrderWhatsAppUrl(
  params: ReadyOrderWhatsAppParams
): string {
  const currency = params.currency ?? 'COP';
  const locale = params.locale ?? 'es-CO';
  const trackingUrl = buildTrackingLink(params.baseUrl, params.orderCode);
  const balanceLine =
    params.remainingBalance > 0
      ? `Saldo pendiente al entregar: ${formatCurrency(params.remainingBalance, currency, locale)}.`
      : 'Tu pedido ya está pagado en su totalidad.';

  const lines = [
    `Hola ${params.customerName}, ¡tu torta de ${params.bakeryName} (pedido #${params.orderCode}) está LISTA PARA ENTREGA!`,
    balanceLine,
    `Revisa el resumen de tu pedido aquí: ${trackingUrl}`,
  ];

  return buildWhatsAppUrl(params.phone, lines.join('\n'));
}
