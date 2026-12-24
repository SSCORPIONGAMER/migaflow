'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  ImageOff,
  Loader2,
  Lock,
  LogOut,
  Maximize2,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { formatDeliveryDate, formatLbsLabel } from '@/lib/format';
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured,
} from '@/lib/supabase/client';
import {
  classifyKitchenBucket,
  COVERAGE_BADGE_META,
  DEFAULT_KITCHEN_TIMEZONE,
  getNextKitchenStatus,
  KITCHEN_BUCKET_LABELS,
  KITCHEN_NEXT_BUTTON_LABELS,
  KITCHEN_STEP_LABELS,
  resolveValidTimeZone,
  type KitchenBucket,
  type KitchenOrderDTO,
  type KitchenStatus,
} from '@/lib/taller';
import {
  MOISTURE_LABELS,
  USER_ROLE_LABELS,
  type UserRole,
} from '@/types/database';

interface TallerPayload {
  source: 'supabase' | 'demo';
  timeZone?: string;
  session: {
    role: UserRole;
    fullName: string;
  };
  bakery: {
    id: string;
    name: string;
    slug: string;
    locale: string;
  };
  orders: KitchenOrderDTO[];
}

type BucketFilter = 'all' | KitchenBucket;
type StatusFilter = 'all' | KitchenStatus;

function getMoistureShortLabel(level: KitchenOrderDTO['moisture_level']): string {
  if (level === 'soaked') return 'Remojado';
  if (level === 'semi_soaked') return 'Semirremojado';
  return 'Tradicional';
}

export function TallerBoardClient() {
  const supabaseConfigured = isSupabaseConfigured();

  // Zona horaria local del navegador (evita desfase UTC entre servidor y pantalla)
  const [clientTimeZone, setClientTimeZone] = useState<string>(
    DEFAULT_KITCHEN_TIMEZONE
  );
  useEffect(() => {
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      setClientTimeZone(resolveValidTimeZone(detected));
    } catch {
      setClientTimeZone(DEFAULT_KITCHEN_TIMEZONE);
    }
  }, []);

  // Auth real con Supabase (cuando existe .env.local)
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(supabaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);

  // Selector de rol solo en modo demo local (owner, advisor, baker permitidos)
  const [demoRole, setDemoRole] = useState<UserRole>('baker');

  const [data, setData] = useState<TallerPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const [bucketFilter, setBucketFilter] = useState<BucketFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Modales de zoom e impresión de ficha única
  const [zoomOrder, setZoomOrder] = useState<KitchenOrderDTO | null>(null);
  const [printOrder, setPrintOrder] = useState<KitchenOrderDTO | null>(null);

  useEffect(() => {
    if (!supabaseConfigured) {
      setAuthLoading(false);
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setAuthLoading(false);
      return;
    }
    supabase.auth.getSession().then(({ data: sessionRes }) => {
      setAccessToken(sessionRes.session?.access_token ?? null);
      setAuthLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_evt, session) => {
      setAccessToken(session?.access_token ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, [supabaseConfigured]);

  function buildAuthHeaders(): Record<string, string> {
    if (supabaseConfigured && accessToken) {
      return { Authorization: `Bearer ${accessToken}` };
    }
    return { 'x-demo-role': demoRole };
  }

  async function loadQueue() {
    if (supabaseConfigured && !accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const tzQuery = encodeURIComponent(clientTimeZone);
      const res = await fetch(`/api/taller/orders?tz=${tzQuery}`, {
        headers: buildAuthHeaders(),
        cache: 'no-store',
      });
      const json = (await res.json()) as TallerPayload & { error?: string };
      if (!res.ok) {
        setError(json.error || 'No se pudo cargar /taller.');
        return;
      }
      setData(json);
    } catch {
      setError('Error de conexión cargando cola de producción.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!authLoading) {
      void loadQueue();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, accessToken, demoRole, clientTimeZone]);

  async function handleLogin(event: React.FormEvent) {
    event.preventDefault();
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setAuthError(null);
    setAuthLoading(true);
    const { data: res, error: signErr } = await supabase.auth.signInWithPassword({
      email: loginEmail.trim(),
      password: loginPassword,
    });
    setAuthLoading(false);
    if (signErr || !res.session) {
      setAuthError(signErr?.message || 'Credenciales inválidas.');
      return;
    }
    setAccessToken(res.session.access_token);
  }

  async function handleLogout() {
    const supabase = getSupabaseBrowserClient();
    if (supabase) await supabase.auth.signOut();
    setAccessToken(null);
    setData(null);
  }

  async function handleAdvance(order: KitchenOrderDTO) {
    const nextStatus = getNextKitchenStatus(order.status);
    if (!nextStatus) return;

    setBusyOrderId(order.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/taller/orders/${order.id}/advance`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildAuthHeaders(),
        },
        body: JSON.stringify({ target_status: nextStatus }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error || 'No se pudo avanzar el estado.');
        return;
      }
      setFeedback(
        `#${order.order_code} pasó a ${KITCHEN_STEP_LABELS[nextStatus]}.`
      );
      await loadQueue();
    } catch {
      setError('Error de red actualizando el pedido.');
    } finally {
      setBusyOrderId(null);
    }
  }

  function handlePrintTicket(order: KitchenOrderDTO) {
    setPrintOrder(order);
    window.setTimeout(() => {
      window.print();
    }, 120);
  }

  useEffect(() => {
    const clearPrint = () => setPrintOrder(null);
    window.addEventListener('afterprint', clearPrint);
    return () => window.removeEventListener('afterprint', clearPrint);
  }, []);

  // Recalcular bucket con la misma zona horaria local en tabs y tarjetas
  const normalizedOrders = useMemo(() => {
    const now = new Date();
    const raw = data?.orders ?? [];
    return raw.map((order) => ({
      ...order,
      bucket: classifyKitchenBucket(
        order.delivery_datetime,
        now,
        clientTimeZone
      ),
    }));
  }, [data?.orders, clientTimeZone]);

  const bucketCounts = useMemo(() => {
    const counts = { all: normalizedOrders.length, today: 0, tomorrow: 0, upcoming: 0 };
    for (const o of normalizedOrders) {
      counts[o.bucket] += 1;
    }
    return counts;
  }, [normalizedOrders]);

  const filteredOrders = useMemo(() => {
    return normalizedOrders.filter((o) => {
      if (bucketFilter !== 'all' && o.bucket !== bucketFilter) return false;
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      return true;
    });
  }, [normalizedOrders, bucketFilter, statusFilter]);

  const locale = data?.bakery.locale ?? 'es-CO';

  // Login Supabase cuando .env.local está activo
  if (supabaseConfigured && !authLoading && !accessToken) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center bg-slate-900 px-4 py-12">
        <div className="rounded-xl border border-slate-700 bg-white p-7 shadow-lg">
          <div className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white">
            <Lock className="h-3.5 w-3.5" />
            Taller · Supabase Auth
          </div>
          <h1 className="mt-3 text-xl font-bold text-slate-900">
            Pantalla de producción
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Acceso habilitado para {USER_ROLE_LABELS.baker},{' '}
            {USER_ROLE_LABELS.advisor} y {USER_ROLE_LABELS.owner}.
          </p>
          <form onSubmit={handleLogin} className="mt-5 space-y-3.5">
            <input
              type="email"
              required
              placeholder="Correo electrónico"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              className="h-11 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <input
              type="password"
              required
              placeholder="Contraseña"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              className="h-11 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            {authError && (
              <p className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                {authError}
              </p>
            )}
            <button
              type="submit"
              className="w-full rounded-lg bg-slate-900 py-3 text-sm font-bold text-white hover:bg-slate-800"
            >
              Entrar a /taller
            </button>
          </form>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      {/* ================================================================
          FICHA EXCLUSIVA DE IMPRESIÓN (@media print) — 1 sola hoja limpia
         ================================================================ */}
      {printOrder && (
        <section className="hidden print-only-single-ticket">
          <div className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-widest text-slate-700">
                {data?.bakery.name} · FICHA DE PRODUCCIÓN (SIN PRECIOS)
              </p>
              <h1 className="text-3xl font-black text-black">
                #{printOrder.order_code}
              </h1>
              <p className="mt-1 text-sm font-bold text-black">
                Entrega: {formatDeliveryDate(printOrder.delivery_datetime, locale)} ({KITCHEN_BUCKET_LABELS[printOrder.bucket]})
              </p>
            </div>
            <div className="text-right">
              <div className="inline-block rounded-lg border-2 border-black px-4 py-1.5 text-xl font-black text-black">
                {COVERAGE_BADGE_META[printOrder.coverage_type].label}
              </div>
              <p className="mt-1 text-xs font-bold text-black">
                Versión v{printOrder.version}
                {printOrder.photo_updated_since_confirm
                  ? ' · FOTO ACTUALIZADA'
                  : printOrder.version > 1
                    ? ' · EDITADO'
                    : ''}
              </p>
            </div>
          </div>

          {(printOrder.allergies || printOrder.cream_accepted_notice) && (
            <div className="mt-3 space-y-1.5">
              {printOrder.allergies && (
                <div className="rounded border-2 border-red-700 bg-red-50 px-3 py-2 text-base font-black text-red-800">
                  ALERGIA CRÍTICA: {printOrder.allergies.toUpperCase()}
                </div>
              )}
              {printOrder.cream_accepted_notice && (
                <div className="rounded border-2 border-red-700 px-3 py-1.5 text-sm font-black text-red-800">
                  CLIENTE ACEPTÓ ACABADO EN CREMA
                </div>
              )}
            </div>
          )}

          <div className="mt-4 grid grid-cols-3 gap-2 rounded border border-slate-400 p-2.5 text-sm">
            <p><strong>Peso:</strong> {formatLbsLabel(printOrder.lbs)}</p>
            <p><strong>Porciones:</strong> {printOrder.requested_portions} porc.</p>
            <p><strong>Humedad:</strong> {MOISTURE_LABELS[printOrder.moisture_level ?? 'dry']}</p>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-4">
            <div className="space-y-2 text-sm text-black">
              <p><strong>Cliente:</strong> {printOrder.customer_name}</p>
              {printOrder.tiers_snapshot.length >= 2 && (
                <p>
                  <strong>Pisos:</strong>{' '}
                  {printOrder.tiers_snapshot
                    .map(
                      (t, i) =>
                        `P${t.tier}${i === 0 ? ' (Base)' : ''}: ${formatLbsLabel(t.lbs)}`
                    )
                    .join(' · ')}
                </p>
              )}
              <p><strong>Bizcocho:</strong> {printOrder.cake_flavor}</p>
              <p><strong>Relleno:</strong> {printOrder.filling_flavor}</p>
              <p>
                <strong>Dedicatoria:</strong>{' '}
                {printOrder.dedication_text
                  ? `"${printOrder.dedication_text}"`
                  : 'Sin dedicatoria'}
              </p>
              {printOrder.intense_color_acknowledged && (
                <p><strong>Pigmento:</strong> Colores intensos en crema</p>
              )}
              {printOrder.addons.length > 0 && (
                <div>
                  <strong>Extras:</strong>
                  <ul className="ml-4 list-disc">
                    {printOrder.addons.map((a) => (
                      <li key={a.addon_id}>
                        {a.name}
                        {a.pricing_type === 'per_unit' ? ` (×${a.quantity})` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {printOrder.customer_notes && (
                <p><strong>Notas de diseño:</strong> {printOrder.customer_notes}</p>
              )}
            </div>

            <div className="flex items-center justify-center rounded border border-slate-400 p-2">
              {printOrder.reference_image_url ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={printOrder.reference_image_url}
                  alt="Referencia"
                  className="max-h-72 w-full object-contain"
                />
              ) : (
                <p className="text-xs font-semibold text-slate-600">
                  Sin foto · solo texto
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* ================================================================
          INTERFAZ EN PANTALLA (Oculta al imprimir una ficha)
         ================================================================ */}
      <div className={printOrder ? 'no-print' : ''}>
        {/* Header sobrio de alto contraste */}
        <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-900 text-white no-print">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-800 text-slate-100 ring-1 ring-slate-700">
                <ChefHat className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-base font-bold tracking-tight text-white">
                    MigaFlow · Taller
                  </h1>
                  <span className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-slate-700">
                    <ShieldCheck className="h-3 w-3" />
                    Sin precios ni teléfonos
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  {data?.bakery.name ?? 'Producción'} · Solo confirmados · Hora local ({clientTimeZone})
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!supabaseConfigured ? (
                <div
                  className="flex items-center gap-0.5 rounded-lg bg-slate-800 p-0.5 text-xs ring-1 ring-slate-700"
                  aria-label="Selector de rol en modo demo local"
                >
                  {(['baker', 'advisor', 'owner'] as UserRole[]).map((role) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => setDemoRole(role)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                        demoRole === role
                          ? 'bg-white text-slate-900'
                          : 'text-slate-300 hover:bg-slate-700 hover:text-white'
                      }`}
                    >
                      {USER_ROLE_LABELS[role]}
                    </button>
                  ))}
                </div>
              ) : (
                data?.session && (
                  <span className="inline-flex h-9 items-center rounded-lg bg-slate-800 px-3 text-xs font-semibold text-slate-100 ring-1 ring-slate-700">
                    Rol: {USER_ROLE_LABELS[data.session.role]}
                  </span>
                )
              )}

              <button
                type="button"
                onClick={() => void loadQueue()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-800 px-3 text-xs font-semibold text-white ring-1 ring-slate-700 transition hover:bg-slate-700"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Actualizar
              </button>

              <Link
                href="/"
                className="inline-flex h-9 items-center rounded-lg border border-slate-700 px-3 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
              >
                Inicio
              </Link>

              {supabaseConfigured && (
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-700 px-3 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Cerrar sesión
                </button>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl space-y-4 px-4 py-4 pb-16 no-print">
          {feedback && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              {feedback}
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" />
              {error}
            </div>
          )}

          {/* Filtros sobrios: Hoy / Mañana / Próximos + Estado */}
          <section className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="inline-flex flex-wrap gap-1.5 rounded-xl border border-slate-300 bg-white p-1">
              {(
                [
                  ['all', `Todos (${bucketCounts.all})`],
                  ['today', `Hoy (${bucketCounts.today})`],
                  ['tomorrow', `Mañana (${bucketCounts.tomorrow})`],
                  ['upcoming', `Próximos (${bucketCounts.upcoming})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setBucketFilter(key)}
                  className={`min-h-[38px] rounded-lg px-3.5 text-xs font-bold transition ${
                    bucketFilter === key
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'Todos estados'],
                  ['CONFIRMADO_AGENDA', 'Confirmados'],
                  ['EN_HORNO', 'En horno'],
                  ['DECORANDO', 'Decorando'],
                  ['LISTO_PARA_ENTREGA', 'Listos'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`min-h-[36px] rounded-lg border px-2.5 text-[11px] font-semibold transition ${
                    statusFilter === key
                      ? 'border-slate-900 bg-slate-200 text-slate-950'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>

          {/* Grid de fichas de producción */}
          {loading && !data ? (
            <div className="flex items-center justify-center py-20 text-sm font-semibold text-slate-600">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Cargando cola de producción...
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="rounded-xl border border-slate-300 bg-white p-10 text-center">
              <ChefHat className="mx-auto h-9 w-9 text-slate-400" />
              <p className="mt-2.5 text-base font-bold text-slate-900">
                Sin pedidos en este filtro
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Solo aparecen pedidos confirmados con anticipo (`CONFIRMADO_AGENDA` en adelante).
              </p>
            </div>
          ) : (
            <div className="grid gap-4 xl:grid-cols-2">
              {filteredOrders.map((order) => {
                const badge = COVERAGE_BADGE_META[order.coverage_type];
                const nextStatus = getNextKitchenStatus(order.status);
                const nextLabel = KITCHEN_NEXT_BUTTON_LABELS[order.status];
                const isBusy = busyOrderId === order.id;
                const hasAllergy = Boolean(order.allergies);
                const hasRiskAlerts = hasAllergy || order.cream_accepted_notice;
                const hasSecondaryChips =
                  order.tiers_snapshot.length >= 2 ||
                  order.intense_color_acknowledged;

                return (
                  <article
                    key={order.id}
                    className={`flex flex-col overflow-hidden rounded-xl bg-white shadow-sm ${
                      hasAllergy
                        ? 'border-2 border-red-600'
                        : 'border border-slate-300'
                    }`}
                  >
                    {/* Cabecera limpia de ficha */}
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3.5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-lg font-extrabold tracking-tight text-slate-950">
                            #{order.order_code}
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                              order.photo_updated_since_confirm || order.version > 1
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-300 bg-white text-slate-700'
                            }`}
                          >
                            v{order.version}
                            {order.photo_updated_since_confirm
                              ? ' · FOTO ACTUALIZADA'
                              : order.version > 1
                                ? ' · EDITADO'
                                : ''}
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase ${
                              order.bucket === 'today'
                                ? 'border-slate-900 bg-slate-800 text-white'
                                : order.bucket === 'tomorrow'
                                  ? 'border-slate-400 bg-slate-200 text-slate-900'
                                  : 'border-slate-300 bg-white text-slate-700'
                            }`}
                          >
                            {KITCHEN_BUCKET_LABELS[order.bucket]}
                          </span>
                        </div>
                        <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-slate-600">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                          {formatDeliveryDate(order.delivery_datetime, locale)}
                          <span className="text-slate-400">·</span>
                          <span className="truncate font-semibold text-slate-800">
                            {order.customer_name}
                          </span>
                        </p>
                      </div>

                      <span
                        className={`shrink-0 rounded-lg border-2 px-3.5 py-1.5 text-sm font-black tracking-wide ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    {/* Alertas críticas: ROJO reservado exclusivamente para riesgo */}
                    {hasRiskAlerts && (
                      <div className="space-y-1 border-b border-red-200 bg-red-600 px-4 py-2.5 text-white">
                        {order.allergies && (
                          <p className="flex items-center gap-2 text-sm font-extrabold">
                            <ShieldAlert className="h-4 w-4 shrink-0" />
                            ALERGIA: {order.allergies.toUpperCase()}
                          </p>
                        )}
                        {order.cream_accepted_notice && (
                          <p className="flex items-center gap-2 text-xs font-bold">
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            CLIENTE ACEPTÓ ACABADO EN CREMA
                          </p>
                        )}
                      </div>
                    )}

                    {/* Cuerpo de ficha */}
                    <div className="flex-1 space-y-3 p-4">
                      {/* Fila compacta única: Peso | Porciones | Humedad */}
                      <div className="grid grid-cols-3 divide-x divide-slate-200 rounded-lg border border-slate-200 bg-slate-50">
                        <div className="px-3 py-2">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                            Peso
                          </p>
                          <p className="text-sm font-extrabold text-slate-900">
                            {formatLbsLabel(order.lbs)}
                          </p>
                        </div>
                        <div className="px-3 py-2">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                            Porciones
                          </p>
                          <p className="text-sm font-extrabold text-slate-900">
                            {order.requested_portions} porc.
                          </p>
                        </div>
                        <div className="px-3 py-2">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                            Humedad
                          </p>
                          <p className="truncate text-sm font-extrabold text-slate-900">
                            {getMoistureShortLabel(order.moisture_level)}
                          </p>
                        </div>
                      </div>

                      {/* Chips compactos secundarios (solo cuando aportan valor) */}
                      {hasSecondaryChips && (
                        <div className="flex flex-wrap gap-1.5">
                          {order.tiers_snapshot.length >= 2 &&
                            order.tiers_snapshot.map((t, idx) => (
                              <span
                                key={t.tier}
                                className="rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-800"
                              >
                                Piso {t.tier}
                                {idx === 0 ? ' (Base)' : ''}: {formatLbsLabel(t.lbs)}
                              </span>
                            ))}
                          {order.intense_color_acknowledged && (
                            <span className="rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-800">
                              Colores intensos en crema
                            </span>
                          )}
                        </div>
                      )}

                      {/* Foto de referencia o barra discreta "Sin foto · solo texto" */}
                      <div className={order.reference_image_url ? 'grid gap-3 sm:grid-cols-12' : 'space-y-2.5'}>
                        {order.reference_image_url ? (
                          <div className="sm:col-span-5">
                            <button
                              type="button"
                              onClick={() => setZoomOrder(order)}
                              className="group relative block w-full overflow-hidden rounded-lg border border-slate-300 bg-slate-50"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={order.reference_image_url}
                                alt={`Referencia #${order.order_code}`}
                                className="h-48 w-full object-contain p-1 transition group-hover:scale-[1.02]"
                              />
                              <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-slate-900/85 px-2 py-1 text-[11px] font-semibold text-white">
                                <Maximize2 className="h-3 w-3" />
                                Zoom
                              </span>
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-500">
                            <ImageOff className="h-3.5 w-3.5 shrink-0" />
                            Sin foto · solo texto
                          </div>
                        )}

                        <div className={order.reference_image_url ? 'space-y-2 sm:col-span-7' : 'space-y-2'}>
                          <div className="rounded-lg border border-slate-200 p-2.5 text-xs">
                            <p className="text-slate-700">
                              <span className="font-semibold text-slate-500">Bizcocho:</span>{' '}
                              <span className="font-bold text-slate-900">{order.cake_flavor}</span>
                            </p>
                            <p className="mt-1 text-slate-700">
                              <span className="font-semibold text-slate-500">Relleno:</span>{' '}
                              <span className="font-bold text-slate-900">{order.filling_flavor}</span>
                            </p>
                          </div>

                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                              Dedicatoria exacta
                            </p>
                            <p className="mt-0.5 text-sm font-bold text-slate-950">
                              {order.dedication_text
                                ? `"${order.dedication_text}"`
                                : 'Sin dedicatoria'}
                            </p>
                          </div>

                          {order.addons.length > 0 && (
                            <div className="rounded-lg border border-slate-200 p-2.5">
                              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                                Extras
                              </p>
                              <ul className="mt-1 space-y-0.5 text-xs font-semibold text-slate-900">
                                {order.addons.map((addon) => (
                                  <li key={addon.addon_id}>
                                    • {addon.name}
                                    {addon.pricing_type === 'per_unit'
                                      ? ` (×${addon.quantity})`
                                      : ''}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {order.customer_notes && (
                            <p className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700">
                              <span className="font-semibold text-slate-500">Notas:</span>{' '}
                              {order.customer_notes}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Pie de acciones limpias y táctiles */}
                    <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 bg-slate-50/70 px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold uppercase text-slate-800">
                          {KITCHEN_STEP_LABELS[order.status]}
                        </span>
                        <button
                          type="button"
                          onClick={() => handlePrintTicket(order)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 transition hover:bg-slate-100"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          Imprimir ficha
                        </button>
                      </div>

                      {nextStatus && nextLabel ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleAdvance(order)}
                          className={`inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold text-white transition active:scale-[0.99] disabled:opacity-60 sm:flex-none ${
                            order.status === 'CONFIRMADO_AGENDA'
                              ? 'bg-slate-900 hover:bg-slate-800'
                              : order.status === 'EN_HORNO'
                                ? 'bg-indigo-700 hover:bg-indigo-800'
                                : 'bg-emerald-700 hover:bg-emerald-800'
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : order.status === 'CONFIRMADO_AGENDA' ? (
                            <Flame className="h-4 w-4" />
                          ) : order.status === 'EN_HORNO' ? (
                            <Sparkles className="h-4 w-4" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" />
                          )}
                          {nextLabel}
                        </button>
                      ) : (
                        <span className="inline-flex min-h-[48px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 text-xs font-bold text-emerald-900">
                          <CheckCircle2 className="h-4 w-4" />
                          Listo · esperando entrega
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </main>
      </div>

      {/* Modal de zoom de foto de referencia */}
      {zoomOrder && zoomOrder.reference_image_url && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/90 p-4 no-print"
          onClick={() => setZoomOrder(null)}
        >
          <div
            className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-3 text-white">
              <div className="flex items-center gap-2.5">
                <span className="text-base font-bold">#{zoomOrder.order_code}</span>
                <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs font-semibold text-slate-200 ring-1 ring-slate-700">
                  {COVERAGE_BADGE_META[zoomOrder.coverage_type].label}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setZoomOrder(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-white hover:bg-slate-700"
                aria-label="Cerrar zoom"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={zoomOrder.reference_image_url}
                alt={`Referencia ampliada #${zoomOrder.order_code}`}
                className="mx-auto max-h-[75vh] w-full object-contain"
              />
            </div>
            {zoomOrder.cream_accepted_notice && (
              <div className="bg-red-600 px-4 py-2 text-center text-xs font-bold text-white">
                CLIENTE ACEPTÓ ACABADO EN CREMA
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
