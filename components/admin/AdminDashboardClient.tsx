'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Ban,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  History,
  ImagePlus,
  Loader2,
  Lock,
  LogOut,
  MessageCircle,
  Pencil,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  formatCurrency,
  formatDeliveryDate,
  formatLbsLabel,
} from '@/lib/format';
import {
  OBSERVED_FIELD_LABELS,
  type EditableOrderField,
} from '@/lib/order-state-machine';
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured,
  ORDER_REFERENCES_BUCKET,
} from '@/lib/supabase/client';
import {
  buildObservedOrderWhatsAppUrl,
  buildQuoteWhatsAppUrl,
  buildReadyOrderWhatsAppUrl,
} from '@/lib/whatsapp';
import {
  AUDIT_ACTOR_ROLE_LABELS,
  COVERAGE_LABELS,
  MOISTURE_LABELS,
  ORDER_STATUS_LABELS,
  USER_ROLE_LABELS,
  type Bakery,
  type CoverageType,
  type CustomOrder,
  type OrderAuditLog,
  type OrderStatus,
  type UserRole,
} from '@/types/database';

interface CapacityDay {
  dayKey: string;
  used: number;
  capacity: number;
  remaining: number;
  isBlocked: boolean;
}

interface AdminPayload {
  source: 'supabase' | 'demo';
  session: {
    userId: string;
    role: UserRole;
    fullName: string;
    email: string;
    bakeryId: string;
  };
  bakery: Bakery;
  orders: CustomOrder[];
  auditLogs: OrderAuditLog[];
  capacityDays: CapacityDay[];
}

type AdminTab = 'review' | 'payments' | 'calendar' | 'all';

const ALL_OBSERVABLE_FIELDS: EditableOrderField[] = [
  'coverage_type',
  'reference_image',
  'lbs',
  'requested_portions',
  'delivery_datetime',
  'dedication_text',
  'allergies',
];

function getStatusBadgeClass(status: OrderStatus): string {
  switch (status) {
    case 'REVISION_ENCARGADO':
      return 'bg-amber-100 text-amber-900 ring-amber-300';
    case 'OBSERVADO_CLIENTE':
      return 'bg-amber-100 text-amber-900 ring-amber-400';
    case 'ESCALADO_MANUAL':
      return 'bg-slate-200 text-slate-900 ring-slate-400';
    case 'ESPERANDO_ANTICIPO':
      return 'bg-slate-100 text-slate-800 ring-slate-300';
    case 'VALIDANDO_PAGO':
      return 'bg-slate-200 text-slate-800 ring-slate-300';
    case 'CONFIRMADO_AGENDA':
    case 'LISTO_PARA_ENTREGA':
    case 'ENTREGADO':
      return 'bg-emerald-100 text-emerald-900 ring-emerald-300';
    case 'EN_HORNO':
    case 'DECORANDO':
      return 'bg-slate-200 text-slate-900 ring-slate-300';
    default:
      return 'bg-red-100 text-red-900 ring-red-300';
  }
}

export function AdminDashboardClient() {
  const supabaseConfigured = isSupabaseConfigured();

  // Auth real con Supabase (si .env.local está presente)
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(supabaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);

  // Selector de rol solo en modo demo local
  const [demoRole, setDemoRole] = useState<UserRole>('owner');

  // Estado operativo
  const [data, setData] = useState<AdminPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>('review');
  const [search, setSearch] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  // Formularios de acción dentro del panel de detalle
  const [observeReason, setObserveReason] = useState('');
  const [observeFields, setObserveFields] = useState<EditableOrderField[]>([
    'coverage_type',
    'reference_image',
  ]);
  const [overrideReason, setOverrideReason] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [paymentAmount, setPaymentAmount] = useState<string>('');
  const [showEditForm, setShowEditForm] = useState(false);
  const [editCoverage, setEditCoverage] = useState<CoverageType>('cream');
  const [editLbs, setEditLbs] = useState<number>(2);
  const [editPortions, setEditPortions] = useState<number>(20);
  const [editDedication, setEditDedication] = useState('');
  const [editAllergies, setEditAllergies] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editRefUrl, setEditRefUrl] = useState<string | null>(null);
  const [editRefPath, setEditRefPath] = useState<string | null>(null);
  const [editRefDirty, setEditRefDirty] = useState(false);
  const [uploadingEditRef, setUploadingEditRef] = useState(false);
  const [customBlockDate, setCustomBlockDate] = useState('');

  // Detectar sesión Supabase existente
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

  async function loadDashboard() {
    if (supabaseConfigured && !accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/orders', {
        headers: buildAuthHeaders(),
        cache: 'no-store',
      });
      const json = (await res.json()) as AdminPayload & { error?: string };
      if (!res.ok) {
        setData(null);
        setError(json.error || 'No se pudo cargar /admin.');
        return;
      }
      setData(json);
      if (json.orders.length > 0 && !selectedOrderId) {
        setSelectedOrderId(json.orders[0].id);
      }
    } catch {
      setError('Error de conexión con el servidor.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!authLoading) {
      void loadDashboard();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, accessToken, demoRole]);

  const selectedOrder = useMemo(() => {
    if (!data || !selectedOrderId) return null;
    return data.orders.find((o) => o.id === selectedOrderId) ?? null;
  }, [data, selectedOrderId]);

  useEffect(() => {
    if (!selectedOrder) return;
    setPaymentAmount(String(selectedOrder.deposit_required));
    setObserveReason(selectedOrder.observation_reason ?? '');
    setOverrideReason('');
    setRejectReason('');
    setShowEditForm(false);
    setEditCoverage(selectedOrder.coverage_type);
    setEditLbs(Number(selectedOrder.lbs));
    setEditPortions(Number(selectedOrder.requested_portions));
    setEditDedication(selectedOrder.dedication_text ?? '');
    setEditAllergies(selectedOrder.allergies ?? '');
    setEditReason('');
    setEditRefUrl(selectedOrder.reference_image_url);
    setEditRefPath(selectedOrder.reference_image_path);
    setEditRefDirty(false);
  }, [selectedOrder?.id, selectedOrder?.version, selectedOrder?.status]);

  async function handleEditRefImageChange(
    event: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = event.target.files?.[0];
    if (!file || !selectedOrder || !data) return;
    if (!file.type.startsWith('image/')) {
      setError('Sube una imagen válida (JPG, PNG o WebP).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('La foto de referencia supera el máximo de 5 MB.');
      return;
    }

    setUploadingEditRef(true);
    setError(null);
    try {
      const supabase = getSupabaseBrowserClient();
      if (supabase && data.source === 'supabase') {
        const ext = file.name.split('.').pop() || 'jpg';
        const filePath = `${data.bakery.id}/refs/${selectedOrder.order_code}-v${selectedOrder.version + 1}-${Date.now()}.${ext}`;
        const { error: uploadErr } = await supabase.storage
          .from(ORDER_REFERENCES_BUCKET)
          .upload(filePath, file, { upsert: true });
        if (!uploadErr) {
          const { data: pub } = supabase.storage
            .from(ORDER_REFERENCES_BUCKET)
            .getPublicUrl(filePath);
          setEditRefUrl(pub.publicUrl);
          setEditRefPath(filePath);
          setEditRefDirty(true);
          return;
        }
      }

      // Modo demo local: persistir como data URL para que se vea en /taller tras recargar
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
        reader.readAsDataURL(file);
      });
      setEditRefUrl(dataUrl);
      setEditRefPath(`${data.bakery.id}/mock/${file.name}`);
      setEditRefDirty(true);
    } catch {
      setError('No se pudo cargar la nueva foto.');
    } finally {
      setUploadingEditRef(false);
    }
  }

  async function handleSupabaseLogin(event: React.FormEvent) {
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
    if (supabase) {
      await supabase.auth.signOut();
    }
    setAccessToken(null);
    setData(null);
  }

  async function runOrderAction(
    orderId: string,
    payload: Record<string, unknown>,
    successMsg: string
  ) {
    setBusyAction(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/action`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildAuthHeaders(),
        },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error || 'No se pudo ejecutar la acción.');
        return;
      }
      setFeedback(successMsg);
      setOverrideReason('');
      setRejectReason('');
      setShowEditForm(false);
      await loadDashboard();
    } catch {
      setError('Error de red ejecutando la acción.');
    } finally {
      setBusyAction(false);
    }
  }

  async function toggleBlockedDate(dayKey: string) {
    if (!dayKey) return;
    setBusyAction(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/blocked-dates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildAuthHeaders(),
        },
        body: JSON.stringify({ dayKey }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error || 'No se pudo actualizar la fecha.');
        return;
      }
      setCustomBlockDate('');
      setFeedback(`Agenda actualizada para ${dayKey}.`);
      await loadDashboard();
    } catch {
      setError('Error actualizando agenda.');
    } finally {
      setBusyAction(false);
    }
  }

  function toggleObserveField(field: EditableOrderField) {
    setObserveFields((prev) =>
      prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field]
    );
  }

  // Pantalla de login real cuando Supabase Auth está configurado
  if (supabaseConfigured && !authLoading && !accessToken) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-12">
        <div className="rounded-xl border border-slate-300 bg-white p-7 shadow-sm">
          <div className="inline-flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900">
            <Lock className="h-3.5 w-3.5" />
            Acceso Staff · Supabase Auth
          </div>
          <h1 className="mt-3 text-2xl font-bold text-slate-900">
            Panel /admin
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Ingresa con tu cuenta de {USER_ROLE_LABELS.owner} o {USER_ROLE_LABELS.advisor}.
          </p>

          <form onSubmit={handleSupabaseLogin} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-900">
                Correo electrónico
              </label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-900">
                Contraseña
              </label>
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
            {authError && (
              <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                {authError}
              </p>
            )}
            <button
              type="submit"
              className="w-full rounded-xl bg-amber-700 py-3 text-sm font-bold text-white hover:bg-amber-700"
            >
              Iniciar sesión
            </button>
          </form>
        </div>
      </main>
    );
  }

  const orders = data?.orders ?? [];
  const reviewQueue = orders.filter(
    (o) =>
      o.status === 'REVISION_ENCARGADO' ||
      o.status === 'ESCALADO_MANUAL' ||
      o.status === 'OBSERVADO_CLIENTE'
  );
  const paymentQueue = orders.filter(
    (o) => o.status === 'VALIDANDO_PAGO' || o.status === 'ESPERANDO_ANTICIPO'
  );
  const confirmedCount = orders.filter(
    (o) =>
      o.status === 'CONFIRMADO_AGENDA' ||
      o.status === 'EN_HORNO' ||
      o.status === 'DECORANDO' ||
      o.status === 'LISTO_PARA_ENTREGA'
  ).length;
  const validatingPaymentCount = orders.filter(
    (o) => o.status === 'VALIDANDO_PAGO'
  ).length;
  const observedCount = orders.filter(
    (o) => o.status === 'OBSERVADO_CLIENTE'
  ).length;
  const pendingReviewCount = orders.filter(
    (o) => o.status === 'REVISION_ENCARGADO'
  ).length;

  const filteredList = (
    activeTab === 'review'
      ? reviewQueue
      : activeTab === 'payments'
        ? paymentQueue
        : orders
  ).filter((o) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      o.order_code.toLowerCase().includes(q) ||
      o.customer_name.toLowerCase().includes(q) ||
      o.customer_phone.toLowerCase().includes(q)
    );
  });

  const selectedLogs = selectedOrder
    ? (data?.auditLogs ?? []).filter((l) => l.order_id === selectedOrder.id)
    : [];

  const appOrigin =
    typeof window !== 'undefined'
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

  const currency = data?.bakery.currency ?? 'COP';
  const locale = data?.bakery.locale ?? 'es-CO';

  return (
    <div className="min-h-screen bg-slate-100 pb-16">
      {/* Header oscuro unificado */}
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-white">
                MigaFlow · Panel
              </h1>
              <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-slate-700">
                {supabaseConfigured ? 'Supabase Auth' : 'Modo demo local'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              {data?.bakery.name ?? 'Pastelería'} · Bandeja de validación, anticipos y capacidad diaria
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!supabaseConfigured ? (
              <div
                className="flex items-center gap-0.5 rounded-lg bg-slate-800 p-0.5 text-xs ring-1 ring-slate-700"
                aria-label="Selector de rol en modo demo local"
              >
                {(['owner', 'advisor', 'baker'] as UserRole[]).map((role) => (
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
              onClick={() => void loadDashboard()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-800 px-3 text-xs font-semibold text-white ring-1 ring-slate-700 transition hover:bg-slate-700"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>

            <Link
              href={data ? `/${data.bakery.slug}` : '/dulce-horno'}
              className="inline-flex h-9 items-center rounded-lg border border-slate-700 px-3 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
            >
              Ver cotizador
            </Link>

            <Link
              href="/taller"
              className="inline-flex h-9 items-center rounded-lg bg-amber-600 px-3 text-xs font-bold text-white transition hover:bg-amber-700"
            >
              Ir a /taller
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

      <main className="mx-auto max-w-7xl space-y-5 px-4 pt-5 sm:px-6">
        {feedback && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-950">
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
            {feedback}
          </div>
        )}
        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-900">
            <AlertTriangle className="h-4 w-4 text-red-700" />
            {error}
          </div>
        )}

        {/* Bloqueo RBAC para rol Pastelero */}
        {!data &&
          error &&
          ((!supabaseConfigured && demoRole === 'baker') ||
            (supabaseConfigured && error.toLowerCase().includes('baker'))) && (
          <div className="rounded-xl border border-slate-300 bg-white p-8 text-center">
            <ShieldAlert className="mx-auto h-10 w-10 text-amber-700" />
            <h2 className="mt-3 text-lg font-bold text-slate-900">
              Acceso restringido para rol {USER_ROLE_LABELS.baker}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              El personal de taller no accede a precios, teléfonos ni aprobación de anticipos.
            </p>
            <Link
              href="/taller"
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-black px-5 py-3 text-sm font-bold text-white hover:bg-slate-800"
            >
              Abrir pantalla /taller
            </Link>
          </div>
        )}

        {data && (
          <>
            {/* KPIs */}
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-300 bg-white p-4">
                <p className="text-xs font-semibold text-slate-600">Revisión encargado</p>
                <p className="mt-1 text-2xl font-bold text-amber-800">{pendingReviewCount}</p>
              </div>
              <div className="rounded-xl border border-slate-300 bg-white p-4">
                <p className="text-xs font-semibold text-slate-600">Validando pago</p>
                <p className="mt-1 text-2xl font-bold text-slate-800">{validatingPaymentCount}</p>
              </div>
              <div className="rounded-xl border border-slate-300 bg-white p-4">
                <p className="text-xs font-semibold text-slate-600">Observados cliente</p>
                <p className="mt-1 text-2xl font-bold text-amber-700">{observedCount}</p>
              </div>
              <div className="rounded-xl border border-slate-300 bg-white p-4">
                <p className="text-xs font-semibold text-slate-600">Confirmados / Taller</p>
                <p className="mt-1 text-2xl font-bold text-emerald-700">{confirmedCount}</p>
              </div>
            </section>

            {/* Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['review', `Por revisar (${reviewQueue.length})`, ClipboardList],
                    ['payments', `Pagos (${paymentQueue.length})`, ShieldCheck],
                    ['calendar', 'Agenda y cupos', CalendarDays],
                    ['all', `Todos (${orders.length})`, History],
                  ] as const
                ).map(([key, label, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveTab(key)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                      activeTab === key
                        ? 'bg-slate-900 text-white shadow-sm'
                        : 'bg-white text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </button>
                ))}
              </div>

              {activeTab !== 'calendar' && (
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar código, nombre..."
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-xs focus:border-slate-900 focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Vista Calendario de capacidad y bloqueo de días */}
            {activeTab === 'calendar' ? (
              <section className="rounded-xl border border-slate-300 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Capacidad diaria ({data.bakery.daily_capacity} cupos / día)
                    </h2>
                    <p className="text-xs text-slate-600">
                      Solo descuentan cupo los pedidos confirmados con anticipo (`CONFIRMADO_AGENDA` o en taller).
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={customBlockDate}
                      onChange={(e) => setCustomBlockDate(e.target.value)}
                      className="h-9 rounded-xl border border-slate-300 px-2.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={!customBlockDate || busyAction}
                      onClick={() => void toggleBlockedDate(customBlockDate)}
                      className="rounded-xl bg-slate-800 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      Bloquear / abrir fecha
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {data.capacityDays.map((day) => {
                    const pct =
                      day.capacity > 0
                        ? Math.min(100, Math.round((day.used / day.capacity) * 100))
                        : 0;
                    return (
                      <div
                        key={day.dayKey}
                        className={`rounded-xl border p-4 ${
                          day.isBlocked
                            ? 'border-red-300 bg-red-50/70'
                            : day.remaining === 0
                              ? 'border-amber-300 bg-amber-50/60'
                              : 'border-slate-300 bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-slate-900">
                            {day.dayKey}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              day.isBlocked
                                ? 'bg-red-200 text-red-900'
                                : day.remaining === 0
                                  ? 'bg-amber-200 text-amber-900'
                                  : 'bg-emerald-100 text-emerald-900'
                            }`}
                          >
                            {day.isBlocked ? 'BLOQUEADO' : `${day.used}/${day.capacity}`}
                          </span>
                        </div>

                        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white">
                          <div
                            className={`h-full rounded-full ${
                              day.isBlocked
                                ? 'bg-red-500'
                                : pct >= 85
                                  ? 'bg-amber-600'
                                  : 'bg-emerald-600'
                            }`}
                            style={{ width: `${day.isBlocked ? 100 : pct}%` }}
                          />
                        </div>

                        <div className="mt-3 flex items-center justify-between text-[11px]">
                          <span className="text-slate-600">
                            {day.isBlocked
                              ? 'Cerrado para agenda'
                              : `${day.remaining} libres`}
                          </span>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void toggleBlockedDate(day.dayKey)}
                            className="font-bold text-amber-800 underline hover:text-amber-950"
                          >
                            {day.isBlocked ? 'Desbloquear' : 'Bloquear'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : (
              /* Vista Split: Lista de pedidos + Panel de detalle */
              <div className="grid gap-5 lg:grid-cols-12">
                {/* Columna lista */}
                <div className="space-y-2.5 lg:col-span-5">
                  {filteredList.length === 0 ? (
                    <div className="rounded-xl border border-slate-300 bg-white p-6 text-center text-sm text-slate-600">
                      No hay pedidos en esta bandeja.
                    </div>
                  ) : (
                    filteredList.map((order) => {
                      const active = order.id === selectedOrderId;
                      return (
                        <button
                          key={order.id}
                          type="button"
                          onClick={() => setSelectedOrderId(order.id)}
                          className={`w-full rounded-xl border p-4 text-left transition ${
                            active
                              ? 'border-amber-700 bg-white ring-2 ring-amber-200 shadow-sm'
                              : 'border-slate-300 bg-white hover:border-amber-400'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-bold text-slate-900">
                                #{order.order_code}{' '}
                                <span className="text-[11px] font-normal text-slate-600">
                                  v{order.version}
                                </span>
                              </p>
                              <p className="text-xs font-medium text-slate-600">
                                {order.customer_name} · {order.lbs} lb{' '}
                                {COVERAGE_LABELS[order.coverage_type]}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ring-1 ${getStatusBadgeClass(order.status)}`}
                            >
                              {ORDER_STATUS_LABELS[order.status]}
                            </span>
                          </div>

                          <div className="mt-2.5 flex items-center justify-between text-xs">
                            <span className="text-slate-600">
                              {formatDeliveryDate(order.delivery_datetime, locale)}
                            </span>
                            <span className="font-bold text-slate-900">
                              {formatCurrency(order.calculated_total, currency, locale)}
                            </span>
                          </div>

                          {order.filter_warnings.length > 0 && (
                            <p className="mt-2 inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                              <AlertTriangle className="h-3 w-3" />
                              {order.filter_warnings.length} alerta(s) del primer filtro
                            </p>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Columna detalle y acciones */}
                <div className="lg:col-span-7">
                  {!selectedOrder ? (
                    <div className="rounded-xl border border-slate-300 bg-white p-10 text-center text-sm text-slate-600">
                      Selecciona un pedido de la lista para revisar detalles y auditoría.
                    </div>
                  ) : (
                    <div className="space-y-4 rounded-xl border border-slate-300 bg-white p-5 shadow-sm sm:p-6">
                      {/* Encabezado detalle */}
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-xl font-bold text-slate-900">
                              #{selectedOrder.order_code}
                            </h2>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${getStatusBadgeClass(selectedOrder.status)}`}
                            >
                              {ORDER_STATUS_LABELS[selectedOrder.status]}
                            </span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                              v{selectedOrder.version}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-600">
                            {selectedOrder.customer_name} · {selectedOrder.customer_phone}
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <Link
                            href={`/p/${selectedOrder.order_code}`}
                            target="_blank"
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-amber-50"
                          >
                            Ver /p/{selectedOrder.order_code}
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => setShowEditForm((v) => !v)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-50"
                          >
                            <Pencil className="h-3 w-3" />
                            Editar
                          </button>
                        </div>
                      </div>

                      {/* Alertas primer filtro */}
                      {selectedOrder.filter_warnings.length > 0 && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
                          <p className="font-bold">Motivos de revisión automática:</p>
                          <ul className="mt-1.5 space-y-1">
                            {selectedOrder.filter_warnings.map((w, idx) => (
                              <li key={`${w.code}-${idx}`} className="flex gap-1.5">
                                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span>{w.message}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {selectedOrder.manual_override_reason && (
                        <div className="rounded-xl border border-slate-400 bg-slate-50 p-3.5 text-xs text-slate-900">
                          <p className="font-bold">Motivo de escalado manual:</p>
                          <p className="mt-1">{selectedOrder.manual_override_reason}</p>
                        </div>
                      )}

                      {selectedOrder.allergies && (
                        <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-800">
                          <ShieldAlert className="h-4 w-4 shrink-0" />
                          Alergias: {selectedOrder.allergies}
                        </div>
                      )}

                      {/* Resumen económico y de producto */}
                      <div className="grid gap-3 text-xs sm:grid-cols-2">
                        <div className="rounded-xl bg-slate-50 p-3">
                          <p className="font-semibold text-slate-600">Producto</p>
                          <p className="mt-0.5 font-bold text-slate-900">
                            {COVERAGE_LABELS[selectedOrder.coverage_type]} ·{' '}
                            {formatLbsLabel(selectedOrder.lbs)} ·{' '}
                            {selectedOrder.requested_portions} porc.
                          </p>
                          {Array.isArray(selectedOrder.tiers_snapshot) &&
                            selectedOrder.tiers_snapshot.length >= 2 && (
                              <p className="mt-0.5 font-semibold text-amber-900">
                                Pisos:{' '}
                                {selectedOrder.tiers_snapshot
                                  .map(
                                    (t) =>
                                      `P${t.tier} ${formatLbsLabel(t.lbs)}`
                                  )
                                  .join(' · ')}
                              </p>
                            )}
                          <p className="mt-0.5 text-slate-600">
                            {selectedOrder.cake_flavor} / {selectedOrder.filling_flavor} ·{' '}
                            {MOISTURE_LABELS[selectedOrder.moisture_level ?? 'dry']}
                          </p>
                          {selectedOrder.intense_color_acknowledged && (
                            <p className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                              Colores intensos en crema confirmados
                            </p>
                          )}
                          {selectedOrder.dedication_text && (
                            <p className="mt-1 italic text-slate-900">
                              “{selectedOrder.dedication_text}”
                            </p>
                          )}
                        </div>
                        <div className="rounded-xl bg-slate-50 p-3">
                          <p className="font-semibold text-slate-600">Resumen financiero</p>
                          <p className="mt-0.5 text-sm font-bold text-slate-900">
                            Total: {formatCurrency(selectedOrder.calculated_total, currency, locale)}
                          </p>
                          <p className="text-amber-900">
                            Anticipo requerido: {formatCurrency(selectedOrder.deposit_required, currency, locale)}
                          </p>
                          <p className="font-semibold text-emerald-800">
                            Anticipo aprobado: {formatCurrency(selectedOrder.deposit_paid_amount, currency, locale)}
                          </p>
                        </div>
                      </div>

                      {/* Imágenes: referencia y comprobante */}
                      {(selectedOrder.reference_image_url ||
                        selectedOrder.payment_receipt_url) && (
                        <div className="grid gap-3 sm:grid-cols-2">
                          {selectedOrder.reference_image_url && (
                            <div className="rounded-xl border border-slate-300 bg-slate-50 p-2.5">
                              <p className="mb-1.5 text-[11px] font-bold text-slate-600">
                                Foto de referencia
                              </p>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={selectedOrder.reference_image_url}
                                alt="Referencia"
                                className="h-44 w-full rounded-xl object-contain"
                              />
                            </div>
                          )}
                          {selectedOrder.payment_receipt_url && (
                            <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-2.5">
                              <p className="mb-1.5 text-[11px] font-bold text-slate-800">
                                Comprobante de anticipo
                              </p>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={selectedOrder.payment_receipt_url}
                                alt="Comprobante"
                                className="h-44 w-full rounded-xl object-contain"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {/* Edición post-confirmación (incrementa version + auditoría) */}
                      {showEditForm && (
                        <div className="space-y-3 rounded-xl border border-slate-300 bg-slate-50 p-4">
                          <p className="text-xs font-bold text-slate-900">
                            Editar pedido (si ya está confirmado, incrementará la versión y se registrará en auditoría)
                          </p>
                          <div className="grid gap-2 sm:grid-cols-3">
                            <select
                              value={editCoverage}
                              onChange={(e) => setEditCoverage(e.target.value as CoverageType)}
                              className="h-9 rounded-xl border border-slate-300 bg-white px-2 text-xs"
                            >
                              <option value="cream">Crema</option>
                              <option value="fondant">Pastillaje / Fondant</option>
                              <option value="semi_naked">Semi-desnuda</option>
                            </select>
                            <input
                              type="number"
                              step="0.5"
                              min="0.5"
                              value={editLbs}
                              onChange={(e) => setEditLbs(Number(e.target.value) || 0.5)}
                              className="h-9 rounded-xl border border-slate-300 bg-white px-2 text-xs"
                              placeholder="Libras"
                            />
                            <input
                              type="number"
                              min="1"
                              value={editPortions}
                              onChange={(e) => setEditPortions(Number(e.target.value) || 1)}
                              className="h-9 rounded-xl border border-slate-300 bg-white px-2 text-xs"
                              placeholder="Porciones"
                            />
                          </div>
                          <div className="grid gap-2 sm:grid-cols-2">
                            <input
                              type="text"
                              value={editDedication}
                              onChange={(e) => setEditDedication(e.target.value)}
                              placeholder="Dedicatoria"
                              className="h-9 rounded-xl border border-slate-300 bg-white px-2 text-xs"
                            />
                            <input
                              type="text"
                              value={editAllergies}
                              onChange={(e) => setEditAllergies(e.target.value)}
                              placeholder="Alergias"
                              className="h-9 rounded-xl border border-slate-300 bg-white px-2 text-xs"
                            />
                          </div>
                          <input
                            type="text"
                            value={editReason}
                            onChange={(e) => setEditReason(e.target.value)}
                            placeholder="Motivo del cambio..."
                            className="h-9 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs"
                          />

                          {/* Reemplazo de foto de referencia en /admin */}
                          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-slate-900">
                                Foto de referencia (reemplazo auditado)
                              </span>
                              <div className="flex items-center gap-2">
                                <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1.5 text-[11px] font-bold text-amber-950 hover:bg-amber-200">
                                  <ImagePlus className="h-3.5 w-3.5" />
                                  {uploadingEditRef
                                    ? 'Cargando...'
                                    : editRefUrl
                                      ? 'Reemplazar foto'
                                      : 'Subir foto'}
                                  <input
                                    type="file"
                                    accept="image/*"
                                    onChange={(e) => void handleEditRefImageChange(e)}
                                    className="hidden"
                                  />
                                </label>
                                {editRefUrl && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditRefUrl(null);
                                      setEditRefPath(null);
                                      setEditRefDirty(true);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1.5 text-[11px] font-bold text-red-800 hover:bg-red-100"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    Quitar
                                  </button>
                                )}
                              </div>
                            </div>
                            {editRefUrl && (
                              <div className="mt-2 flex items-center gap-3">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={editRefUrl}
                                  alt="Vista previa nueva foto"
                                  className="h-20 w-24 rounded-lg border border-slate-300 bg-slate-50 object-contain"
                                />
                                {editRefDirty && (
                                  <span className="rounded-lg bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-950">
                                    Nueva foto lista — incrementará versión al guardar
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={busyAction || uploadingEditRef}
                            onClick={() =>
                              void runOrderAction(
                                selectedOrder.id,
                                {
                                  action: 'UPDATE_ORDER_DETAILS',
                                  reason: editReason,
                                  updates: {
                                    coverage_type: editCoverage,
                                    lbs: editLbs,
                                    requested_portions: editPortions,
                                    dedication_text: editDedication,
                                    allergies: editAllergies,
                                    ...(editRefDirty
                                      ? {
                                          reference_image_url: editRefUrl,
                                          reference_image_path: editRefPath,
                                        }
                                      : {}),
                                  },
                                },
                                editRefDirty
                                  ? 'Foto de referencia actualizada, versión incrementada y evento auditado.'
                                  : 'Pedido actualizado y auditado.'
                              )
                            }
                            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
                          >
                            Guardar cambios (v{selectedOrder.version + (['CONFIRMADO_AGENDA', 'EN_HORNO', 'DECORANDO', 'LISTO_PARA_ENTREGA'].includes(selectedOrder.status) ? 1 : 0)})
                          </button>
                        </div>
                      )}

                      {/* ======================================================
                          ACCIONES DE FLUJO
                         ====================================================== */}
                      <div className="space-y-3 border-t border-slate-200 pt-4">
                        {/* Aprobar comprobante de anticipo -> CONFIRMADO_AGENDA */}
                        {(selectedOrder.status === 'VALIDANDO_PAGO' ||
                          selectedOrder.status === 'ESPERANDO_ANTICIPO') && (
                          <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-4">
                            <p className="text-xs font-bold text-emerald-950">
                              Blindaje financiero: aprobar anticipo → CONFIRMADO_AGENDA (descuenta 1 cupo del día)
                            </p>
                            <div className="mt-2.5 flex flex-wrap items-center gap-2">
                              <input
                                type="number"
                                value={paymentAmount}
                                onChange={(e) => setPaymentAmount(e.target.value)}
                                className="h-10 w-40 rounded-xl border border-emerald-300 bg-white px-3 text-sm font-bold text-slate-900"
                                aria-label="Monto anticipo aprobado"
                              />
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() =>
                                  void runOrderAction(
                                    selectedOrder.id,
                                    {
                                      action: 'APPROVE_PAYMENT',
                                      deposit_paid_amount: Number(paymentAmount),
                                    },
                                    `Anticipo aprobado. #${selectedOrder.order_code} pasó a CONFIRMADO_AGENDA y descontó 1 cupo.`
                                  )
                                }
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                Aprobar comprobante de anticipo
                              </button>
                            </div>

                            {selectedOrder.status === 'VALIDANDO_PAGO' && (
                              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-emerald-200 pt-3">
                                <input
                                  type="text"
                                  value={rejectReason}
                                  onChange={(e) => setRejectReason(e.target.value)}
                                  placeholder="Motivo si el comprobante no es válido..."
                                  className="h-9 flex-1 rounded-xl border border-red-200 bg-white px-3 text-xs"
                                />
                                <button
                                  type="button"
                                  disabled={busyAction || rejectReason.trim().length < 5}
                                  onClick={() =>
                                    void runOrderAction(
                                      selectedOrder.id,
                                      { action: 'REJECT_PAYMENT', reason: rejectReason },
                                      'Comprobante rechazado; pedido volvió a ESPERANDO_ANTICIPO.'
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  Rechazar
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Aprobar revisión -> ESPERANDO_ANTICIPO */}
                        {(selectedOrder.status === 'REVISION_ENCARGADO' ||
                          selectedOrder.status === 'ESCALADO_MANUAL') && (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() =>
                                void runOrderAction(
                                  selectedOrder.id,
                                  { action: 'APPROVE_REVIEW' },
                                  `#${selectedOrder.order_code} aprobado para pago de anticipo.`
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-amber-700"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              Aprobar revisión → Esperando anticipo
                            </button>
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() =>
                                void runOrderAction(
                                  selectedOrder.id,
                                  { action: 'ARCHIVE_NO_CAPACITY' },
                                  'Pedido archivado sin cupo.'
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Ban className="h-3.5 w-3.5" />
                              Archivar sin cupo
                            </button>
                          </div>
                        )}

                        {/* Marcar OBSERVADO_CLIENTE (con campos editables específicos) */}
                        {selectedOrder.status !== 'ENTREGADO' &&
                          selectedOrder.status !== 'CONFIRMADO_AGENDA' && (
                            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
                              <p className="text-xs font-bold text-amber-950">
                                Observar cliente (solo edita los campos seleccionados en /p/{selectedOrder.order_code})
                              </p>
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {ALL_OBSERVABLE_FIELDS.map((field) => {
                                  const checked = observeFields.includes(field);
                                  return (
                                    <button
                                      key={field}
                                      type="button"
                                      onClick={() => toggleObserveField(field)}
                                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                                        checked
                                          ? 'bg-amber-600 text-white'
                                          : 'bg-white text-amber-900 ring-1 ring-amber-300'
                                      }`}
                                    >
                                      {OBSERVED_FIELD_LABELS[field]}
                                    </button>
                                  );
                                })}
                              </div>
                              <div className="mt-2.5 flex flex-wrap gap-2">
                                <input
                                  type="text"
                                  value={observeReason}
                                  onChange={(e) => setObserveReason(e.target.value)}
                                  placeholder="Explica qué debe confirmar o ajustar el cliente..."
                                  className="h-9 flex-1 rounded-xl border border-amber-400 bg-white px-3 text-xs"
                                />
                                <button
                                  type="button"
                                  disabled={
                                    busyAction ||
                                    observeReason.trim().length < 5 ||
                                    observeFields.length === 0
                                  }
                                  onClick={() =>
                                    void runOrderAction(
                                      selectedOrder.id,
                                      {
                                        action: 'MARK_OBSERVED',
                                        reason: observeReason,
                                        observed_fields: observeFields,
                                      },
                                      'Pedido marcado como OBSERVADO_CLIENTE.'
                                    )
                                  }
                                  className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-40"
                                >
                                  Marcar observado
                                </button>
                              </div>
                            </div>
                          )}

                        {/* Override manual (ESCALADO_MANUAL) con motivo obligatorio */}
                        <div className="rounded-xl border border-slate-300 bg-slate-50 p-4">
                          <p className="text-xs font-bold text-slate-900">
                            Override manual → ESCALADO_MANUAL (motivo obligatorio, queda en auditoría como MANUAL_OVERRIDE)
                          </p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <input
                              type="text"
                              value={overrideReason}
                              onChange={(e) => setOverrideReason(e.target.value)}
                              placeholder="Motivo obligatorio (mín. 5 caracteres)..."
                              className="h-9 flex-1 rounded-xl border border-slate-400 bg-white px-3 text-xs"
                            />
                            <button
                              type="button"
                              disabled={busyAction || overrideReason.trim().length < 5}
                              onClick={() =>
                                void runOrderAction(
                                  selectedOrder.id,
                                  {
                                    action: 'MANUAL_OVERRIDE',
                                    reason: overrideReason,
                                  },
                                  `#${selectedOrder.order_code} escalado manualmente y auditado como MANUAL_OVERRIDE.`
                                )
                              }
                              className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-40"
                            >
                              Escalar manual
                            </button>
                          </div>
                        </div>

                        {/* Atajos WhatsApp cero-API */}
                        <div className="flex flex-wrap gap-2 pt-1">
                          <a
                            href={buildQuoteWhatsAppUrl({
                              phone: selectedOrder.customer_phone,
                              baseUrl: appOrigin,
                              bakeryName: data.bakery.name,
                              orderCode: selectedOrder.order_code,
                              customerName: selectedOrder.customer_name,
                              coverageType: selectedOrder.coverage_type,
                              lbs: selectedOrder.lbs,
                              deliveryDateLabel: formatDeliveryDate(
                                selectedOrder.delivery_datetime,
                                locale
                              ),
                              calculatedTotal: selectedOrder.calculated_total,
                              depositRequired: selectedOrder.deposit_required,
                              status: selectedOrder.status,
                              currency,
                              locale,
                            })}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            WA: Cotización / Link
                          </a>

                          {selectedOrder.status === 'OBSERVADO_CLIENTE' && (
                            <a
                              href={buildObservedOrderWhatsAppUrl({
                                phone: selectedOrder.customer_phone,
                                baseUrl: appOrigin,
                                bakeryName: data.bakery.name,
                                orderCode: selectedOrder.order_code,
                                customerName: selectedOrder.customer_name,
                                reason:
                                  selectedOrder.observation_reason ||
                                  'Revisa el detalle observado en tu enlace.',
                              })}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-2 text-xs font-bold text-white hover:bg-amber-700"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              WA: Notificar observación
                            </a>
                          )}

                          {selectedOrder.status === 'LISTO_PARA_ENTREGA' && (
                            <a
                              href={buildReadyOrderWhatsAppUrl({
                                phone: selectedOrder.customer_phone,
                                baseUrl: appOrigin,
                                bakeryName: data.bakery.name,
                                orderCode: selectedOrder.order_code,
                                customerName: selectedOrder.customer_name,
                                remainingBalance: Math.max(
                                  0,
                                  selectedOrder.calculated_total -
                                    selectedOrder.deposit_paid_amount
                                ),
                                currency,
                                locale,
                              })}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              WA: Listo para entrega
                            </a>
                          )}
                        </div>
                      </div>

                      {/* Historial de auditoría */}
                      <div className="border-t border-slate-200 pt-4">
                        <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                          <History className="h-3.5 w-3.5" />
                          Auditoría (order_audit_logs)
                        </h3>
                        <ul className="mt-2.5 space-y-2">
                          {selectedLogs.map((log) => (
                            <li
                              key={log.id}
                              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1">
                                <span className="font-bold text-slate-900">
                                  {log.action}{' '}
                                  <span className="font-normal text-slate-600">
                                    (v{log.order_version} ·{' '}
                                    {AUDIT_ACTOR_ROLE_LABELS[log.actor_role] ??
                                      log.actor_role}
                                    )
                                  </span>
                                </span>
                                <span className="text-[11px] text-slate-600">
                                  {formatDeliveryDate(log.created_at, locale)}
                                </span>
                              </div>
                              {log.previous_status && log.new_status && (
                                <p className="mt-0.5 text-[11px] text-amber-800">
                                  {log.previous_status} → {log.new_status}
                                </p>
                              )}
                              {log.reason && (
                                <p className="mt-0.5 text-slate-600">{log.reason}</p>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
