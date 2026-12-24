/**
 * Helpers deterministas de formato para moneda y fechas.
 */

export function formatCurrency(
  amount: number,
  currency = 'COP',
  locale = 'es-CO'
): string {
  const hasDecimals = Math.abs(amount - Math.round(amount)) > 0.001;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(amount);
}

export function formatDeliveryDate(
  isoString: string,
  locale = 'es-CO'
): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export const COMMERCIAL_LB_OPTIONS = [
  { value: 0.5, label: '1/2 lb' },
  { value: 1, label: '1 lb' },
  { value: 1.5, label: '1 y 1/2 lb' },
  { value: 2, label: '2 lb' },
  { value: 2.5, label: '2 y 1/2 lb' },
  { value: 3, label: '3 lb' },
  { value: 4, label: '4 lb' },
  { value: 5, label: '5 lb' },
] as const;

/**
 * Formatea pesos decimales en fracciones comerciales legibles en pastelería.
 * Ej.: `0.5` -> `"1/2 lb"`, `1.5` -> `"1 y 1/2 lb"`, `2` -> `"2 lb"`.
 */
export function formatLbsLabel(lbs: number): string {
  const safe = Number(lbs);
  if (!Number.isFinite(safe) || safe <= 0) return '0 lb';
  const whole = Math.floor(safe);
  const fraction = safe - whole;
  if (Math.abs(fraction - 0.5) < 0.01) {
    return whole === 0 ? '1/2 lb' : `${whole} y 1/2 lb`;
  }
  const rounded = Math.round(safe * 100) / 100;
  return `${rounded} lb`;
}

/**
 * Devuelve una fecha por defecto para el input `datetime-local` con `hoursAhead`
 * horas de anticipación, redondeada a la siguiente hora exacta.
 */
export function getDefaultDeliveryInputValue(hoursAhead = 72): string {
  const target = new Date(Date.now() + hoursAhead * 60 * 60 * 1000);
  target.setMinutes(0, 0, 0);
  // Ajustar a hora local para datetime-local
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = target.getFullYear();
  const month = pad(target.getMonth() + 1);
  const day = pad(target.getDate());
  const hour = pad(Math.min(18, Math.max(10, target.getHours())));
  return `${year}-${month}-${day}T${hour}:00`;
}
