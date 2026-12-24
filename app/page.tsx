import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  Calculator,
  ChefHat,
  Eye,
  LayoutDashboard,
  MessageSquareWarning,
  Receipt,
  Store,
} from 'lucide-react';

const VALUE_CARDS = [
  {
    icon: Calculator,
    title: 'Cotización exacta por libra',
    description:
      'Reglas claras para crema, pastillaje, pisos y mesa dulce. Sin cuentas manuales en chat.',
  },
  {
    icon: Eye,
    title: 'Menos reclamos por fotos',
    description:
      'Si la foto parece pastillaje y piden crema, el sistema avisa y pide confirmación antes de pasar a horno.',
  },
  {
    icon: ChefHat,
    title: 'Taller sin teléfonos rotos',
    description:
      'Tus pasteleros ven solo foto, sabores, alergias en rojo y hora de entrega. Cero precios ni distracciones.',
  },
] as const;

const DEMO_LINKS = [
  {
    label: 'Vista del cliente',
    href: '/dulce-horno',
    icon: Store,
  },
  {
    label: 'Panel del dueño',
    href: '/admin',
    icon: LayoutDashboard,
  },
  {
    label: 'Pantalla de taller',
    href: '/taller',
    icon: ChefHat,
  },
  {
    label: 'Ejemplo: pedido por corregir',
    href: '/p/DH-2026-OBS1',
    icon: MessageSquareWarning,
  },
  {
    label: 'Ejemplo: comprobante de pago',
    href: '/p/DH-2026-PAY1',
    icon: Receipt,
  },
] as const;

export default function HomePage() {
  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      {/* Cabecera oscura unificada */}
      <header className="border-b border-slate-800 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-3.5 sm:px-8">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-amber-500 ring-1 ring-slate-700">
              <ChefHat className="h-4 w-4" />
            </div>
            <span className="text-sm font-bold tracking-tight text-white">
              MigaFlow
            </span>
          </div>
          <Link
            href="/admin"
            className="inline-flex items-center rounded-lg border border-slate-700 px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-800 hover:text-white"
          >
            Entrar al panel
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 sm:px-8">
        {/* Hero principal */}
        <section className="py-16 sm:py-24">
          <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
            <span className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-semibold tracking-wide text-slate-700 shadow-sm">
              Sistema de pedidos para pastelerías
            </span>

            <h1 className="mt-6 text-4xl font-extrabold leading-[1.08] tracking-tight text-slate-900 sm:text-5xl lg:text-[3.5rem]">
              Deja de perder dinero por tortas mal anotadas.
            </h1>

            <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-slate-600 sm:text-xl">
              Tus clientes cotizan por libra en un minuto, confirman el acabado
              de su foto y pagan el anticipo. A tu taller le llega la orden
              limpia y sin errores.
            </p>

            <div className="mt-9 flex w-full flex-col flex-wrap items-center justify-center gap-3 sm:flex-row">
              <Link
                href="/dulce-horno"
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-blue-600 bg-blue-600 px-6 py-3.5 text-sm font-bold text-white shadow-sm transition hover:border-blue-700 hover:bg-blue-700 active:scale-[0.99] sm:w-auto"
              >
                Probar cotizador en vivo
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/admin"
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-blue-600 bg-blue-600 px-6 py-3.5 text-sm font-bold text-white shadow-sm transition hover:border-blue-700 hover:bg-blue-700 active:scale-[0.99] sm:w-auto"
              >
                Entrar al panel
              </Link>
            </div>
          </div>
        </section>

        {/* Propuesta de valor (3 tarjetas en fila) */}
        <section className="pb-16 sm:pb-24">
          <div className="grid gap-5 md:grid-cols-3">
            {VALUE_CARDS.map(({ icon: Icon, title, description }) => (
              <article
                key={title}
                className="rounded-xl border border-slate-300 bg-white p-6 shadow-sm"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white">
                  <Icon className="h-5 w-5" />
                </div>
                <h2 className="mt-5 text-base font-bold text-slate-900">
                  {title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  {description}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* Bloque separado y discreto: Explorar la demo */}
        <section className="border-t border-slate-300 py-12 sm:py-14">
          <div className="rounded-xl border border-slate-300 bg-slate-200/60 p-6 sm:p-8">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Explorar la demo
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Recorre cada pantalla con datos de ejemplo listos para probar.
              </p>
            </div>

            <div className="mt-5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {DEMO_LINKS.map(({ label, href, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className="group flex items-center justify-between gap-3 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-900 shadow-sm transition hover:border-slate-500 hover:bg-slate-50"
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="h-4 w-4 shrink-0 text-slate-500 transition group-hover:text-slate-900" />
                    <span className="truncate">{label}</span>
                  </span>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:text-slate-900" />
                </Link>
              ))}
            </div>
            <p className="mt-5 text-[11px] text-slate-500">
              MigaFlow · migaflow.co — Pastelería de ejemplo: Dulce Horno Artesanal.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
