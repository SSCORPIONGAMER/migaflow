import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'MigaFlow — Sistema de pedidos para pastelerías',
  description:
    'Tus clientes cotizan por libra en un minuto, confirman el acabado de su foto y pagan el anticipo. A tu taller le llega la orden limpia y sin errores.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es">
      <body className="min-h-screen bg-slate-100 text-slate-900 antialiased selection:bg-slate-200 selection:text-slate-900">
        {children}
      </body>
    </html>
  );
}
