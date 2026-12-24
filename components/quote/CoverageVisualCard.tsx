'use client';

import { CheckCircle2 } from 'lucide-react';
import { formatCurrency } from '@/lib/format';
import type { BakeryPricingRule, CoverageType } from '@/types/database';

interface CoverageVisualCardProps {
  rule: BakeryPricingRule;
  selected: boolean;
  currency: string;
  locale: string;
  onSelect: (coverage: CoverageType) => void;
}

function CoverageIllustration({ type }: { type: CoverageType }) {
  if (type === 'fondant') {
    return (
      <svg viewBox="0 0 88 58" className="h-14 w-full" aria-hidden="true">
        <rect x="18" y="20" width="52" height="30" rx="2" fill="#e2e8f0" stroke="#0f172a" strokeWidth="2" />
        <rect x="18" y="20" width="52" height="8" rx="1" fill="#cbd5e1" />
        <rect x="29" y="8" width="30" height="12" rx="1" fill="#f8fafc" stroke="#0f172a" strokeWidth="2" />
        <circle cx="44" cy="4" r="3" fill="#0f172a" />
        <line x1="12" y1="50" x2="76" y2="50" stroke="#334155" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (type === 'semi_naked') {
    return (
      <svg viewBox="0 0 88 58" className="h-14 w-full" aria-hidden="true">
        <rect x="20" y="18" width="48" height="32" rx="4" fill="#cbd5e1" stroke="#334155" strokeWidth="2" />
        <line x1="20" y1="28" x2="68" y2="28" stroke="#f8fafc" strokeWidth="4" />
        <line x1="20" y1="39" x2="68" y2="39" stroke="#f8fafc" strokeWidth="4" />
        <circle cx="36" cy="14" r="3.5" fill="#475569" />
        <circle cx="45" cy="12" r="4" fill="#334155" />
        <circle cx="53" cy="15" r="3" fill="#64748b" />
        <line x1="12" y1="50" x2="76" y2="50" stroke="#334155" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 88 58" className="h-14 w-full" aria-hidden="true">
      <rect x="20" y="18" width="48" height="32" rx="7" fill="#f8fafc" stroke="#0f172a" strokeWidth="2" />
      <path
        d="M20 26 Q28 33 34 25 T48 27 T62 24 L68 27 L68 18 L20 18 Z"
        fill="#cbd5e1"
      />
      <path
        d="M26 18 Q30 10 35 18 Q40 9 44 18 Q49 10 54 18 Q58 11 62 18"
        fill="#f8fafc"
        stroke="#0f172a"
        strokeWidth="1.8"
      />
      <line x1="12" y1="50" x2="76" y2="50" stroke="#334155" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

const TEXTURE_CUE: Record<CoverageType, string> = {
  cream: 'Suave / Orgánico',
  fondant: 'Rígido / Figuras 3D',
  semi_naked: 'Rústico / Capa fina',
  other: 'Personalizado',
};

export function CoverageVisualCard({
  rule,
  selected,
  currency,
  locale,
  onSelect,
}: CoverageVisualCardProps) {
  return (
    <button
      type="button"
      onClick={() => onSelect(rule.coverage_type)}
      aria-pressed={selected}
      className={`group relative flex flex-col rounded-xl border p-4 text-left transition ${
        selected
          ? 'border-slate-900 bg-slate-50 ring-2 ring-slate-900/20 shadow-sm'
          : 'border-slate-300 bg-white hover:border-slate-500 hover:bg-slate-50/60'
      }`}
    >
      {selected && (
        <CheckCircle2 className="absolute right-3 top-3 h-5 w-5 text-slate-900" />
      )}

      <div className="mb-2 rounded-lg border border-slate-200 bg-slate-100 px-2 py-2">
        <CoverageIllustration type={rule.coverage_type} />
      </div>

      <span className="inline-flex w-fit rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
        {TEXTURE_CUE[rule.coverage_type]}
      </span>

      <h3 className="mt-2 text-base font-bold text-slate-900">
        {rule.display_name}
      </h3>

      {rule.description && (
        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
          {rule.description}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-1 border-t border-slate-200 pt-2.5">
        <span className="text-sm font-bold text-slate-900">
          {formatCurrency(Number(rule.price_per_lb), currency, locale)}
          <span className="text-xs font-normal text-slate-500"> / lb</span>
        </span>
        <span className="text-[11px] font-medium text-slate-600">
          Mín. {rule.min_lbs} lb · {rule.portions_per_lb} porc/lb
        </span>
      </div>
    </button>
  );
}
