import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { DragDropContext, Droppable, Draggable, type DropResult } from '@hello-pangea/dnd';
import axios from 'axios';
import { useAdminAuthStore } from '../../../stores/auth.store';

const API = import.meta.env.VITE_API_URL ?? 'https://api.jothisham.com/api/v1';
function authHeaders() {
  const token = useAdminAuthStore.getState().accessToken;
  return { Authorization: `Bearer ${token}` };
}

interface PlanLimits {
  // Jathagam
  accessJathagam: boolean; accessJathagamCreate: boolean;
  accessJathagamDetail: boolean; accessKocharamCompare: boolean;
  // Porutham
  accessPorutham: boolean; accessAdvancedMatching: boolean;
  // Panchangam
  accessPanchangam: boolean; accessPanchangamCalendar: boolean;
  accessMuhurtam: boolean; accessGocharaChart: boolean;
  // Home
  accessNallaNeram: boolean; accessRasiBalan: boolean; accessVeeduBalan: boolean;
  // Other
  accessPdfDownload: boolean; accessReminders: boolean; accessAiFeatures: boolean;
  accessPrasannaJothidam: boolean;
  accessNumerology: boolean;
  accessKaiRekhai: boolean;
  accessPanjaPatchi: boolean;
  // Counts
  jathagamCount: number; basicPoruthamCount: number; advancedPoruthamCount: number;
  muhurtamSearchCount: number; rasiBalanSearchCount: number;
  reminderCount: number; pdfDownloadCount: number; aiTokensCount: number;
  advancedMatching: boolean;
  // Per-Prasanna-category limits, keyed by category id. Missing entries =
  // fully unlimited (see astro-BE prasanna-limit.service.ts).
  prasannaLimits: Record<string, { dailyLimit: number; totalLimit: number; singlePrice: number }>;
  // Same shape, keyed by numerology report type ('profile', 'compatibility',
  // or a category id like 'vehicle'). Missing entries = fully unlimited.
  numerologyLimits: Record<string, { dailyLimit: number; totalLimit: number; singlePrice: number }>;
  // Same shape again — Kai Rekhai has a single fixed 'reading' key today.
  // lifetimeLimit is separate from totalLimit: totalLimit resets every
  // billing period, lifetimeLimit never resets (counts every reading ever).
  // Optional/missing = unlimited, same convention as the other count fields.
  kaiRekhaiLimits: Record<string, { dailyLimit: number; totalLimit: number; lifetimeLimit?: number; singlePrice: number }>;
}

// Per-country override of every price field below — an admin only needs to
// fill in the fields that should actually differ for that country; anything
// left unset falls back to the plan's default (no automatic FX conversion,
// see astro-BE's plan-pricing.util.ts).
interface CountryPriceOverride {
  price?: number;
  currency?: string;
  singleJathagamPrice?: number;
  singlePoruthamPrice?: number;
  prasannaLimits?: Record<string, { singlePrice: number }>;
  numerologyLimits?: Record<string, { singlePrice: number }>;
  kaiRekhaiLimits?: Record<string, { singlePrice: number }>;
}

interface Plan {
  _id: string; slug: string; name: string; description: string;
  price: number; currency: string; isFree: boolean; isActive: boolean; isPopular: boolean;
  sortOrder: number; limits: PlanLimits;
  yearlyEnabled: boolean; yearlyDiscountPercent: number;
  singleJathagamPrice?: number; singlePoruthamPrice?: number;
  countryPricing?: Record<string, CountryPriceOverride>;
}

// ─── Field definitions ────────────────────────────────────────────────────────

type FieldDef = { key: keyof PlanLimits; label: string; bool: boolean; hint?: string };
type Section  = { title: string; icon: string; fields: FieldDef[] };

const ACCESS_SECTIONS: Section[] = [
  {
    title: 'Jathagam (Horoscope)',
    icon: '🌟',
    fields: [
      { key: 'accessJathagam',       label: 'List screen',           bool: true },
      { key: 'accessJathagamCreate', label: 'Create new chart',      bool: true },
      { key: 'accessJathagamDetail', label: 'View full detail',      bool: true },
      { key: 'accessKocharamCompare',label: 'Kocharam compare',      bool: true },
    ],
  },
  {
    title: 'Porutham (Matching)',
    icon: '💑',
    fields: [
      { key: 'accessPorutham',        label: 'Basic porutham tab',   bool: true },
      { key: 'accessAdvancedMatching',label: 'Advanced matching',    bool: true },
    ],
  },
  {
    title: 'Panchangam',
    icon: '📅',
    fields: [
      { key: 'accessPanchangam',        label: 'Main screen',        bool: true },
      { key: 'accessPanchangamCalendar',label: 'Calendar screen',    bool: true },
      { key: 'accessMuhurtam',          label: 'Muhurtam',           bool: true },
      { key: 'accessGocharaChart',      label: 'Gochara chart',      bool: true },
    ],
  },
  {
    title: 'Home Features',
    icon: '🏠',
    fields: [
      { key: 'accessNallaNeram', label: 'Nalla Neram / Horai', bool: true },
      { key: 'accessRasiBalan',  label: 'Rasi Balan',          bool: true },
      { key: 'accessVeeduBalan', label: 'Veedu Balan',         bool: true },
    ],
  },
  {
    title: 'Other Features',
    icon: '⚙️',
    fields: [
      { key: 'accessPdfDownload', label: 'PDF Export',    bool: true },
      { key: 'accessReminders',   label: 'Reminders',     bool: true },
      { key: 'accessAiFeatures',  label: 'AI Features',   bool: true },
    ],
  },
  {
    title: 'Prasanna Jothidam',
    icon: '✨',
    fields: [
      { key: 'accessPrasannaJothidam', label: 'Prasanna Jothidam module', bool: true },
    ],
  },
  {
    title: 'Numerology',
    icon: '🔮',
    fields: [
      { key: 'accessNumerology', label: 'Numerology module', bool: true },
    ],
  },
  {
    title: 'Kai Rekhai Jothidam',
    icon: '🖐️',
    fields: [
      { key: 'accessKaiRekhai', label: 'Kai Rekhai (Palmistry) module — off until you\'re ready to launch it', bool: true },
    ],
  },
  {
    title: 'Panja Patchi',
    icon: '🦚',
    fields: [
      { key: 'accessPanjaPatchi', label: 'Panja Patchi screen — users without it see the feature intro and a Subscribe button', bool: true },
    ],
  },
];

// Flat list for "Enable All / Disable All" and card display
const PAGE_ACCESS_FIELDS: FieldDef[] = ACCESS_SECTIONS.flatMap(s => s.fields);

const COUNT_FIELDS: FieldDef[] = [
  { key: 'jathagamCount',         label: 'Jathagam Charts',    bool: false, hint: '-1 = ∞' },
  { key: 'basicPoruthamCount',    label: 'Basic Porutham',     bool: false, hint: '-1 = ∞' },
  { key: 'advancedPoruthamCount', label: 'Advanced Matching',  bool: false, hint: '-1 = ∞' },
  { key: 'muhurtamSearchCount',   label: 'Muhurtam Searches',  bool: false, hint: '-1 = ∞' },
  { key: 'rasiBalanSearchCount',  label: 'Rasi Balan Searches',bool: false, hint: '-1 = ∞' },
  { key: 'reminderCount',         label: 'Reminders',          bool: false, hint: '-1 = ∞' },
  { key: 'pdfDownloadCount',      label: 'PDF Downloads',      bool: false, hint: '0 = blocked' },
  { key: 'aiTokensCount',         label: 'AI Tokens',          bool: false, hint: '-1 = ∞, 0 = off' },
];

const ALL_FIELDS = [...PAGE_ACCESS_FIELDS, ...COUNT_FIELDS];

// Mirrors the category ids used in astro-mob's categories/manifest.ts and
// astro-BE's rule-engine.ts — these three lists are independently maintained
// per-codebase (no shared package), same as every other cross-cutting id in
// this app; keep in sync by hand when a new category ships.
const PRASANNA_CATEGORIES: { id: string; label: string }[] = [
  { id: 'coin',   label: '🪙 Coin' },
  { id: 'number', label: '🔢 Number' },
  { id: 'dice',   label: '🎲 Dice' },
  { id: 'flower', label: '🌸 Flower' },
  { id: 'temple', label: '🛕 Temple' },
  { id: 'cowrie', label: '🐚 Cowrie / Sangu' },
  { id: 'parrot', label: '🦜 Parrot' },
  { id: 'yesno',  label: '🙏 Yes / No' },
  { id: 'time',   label: '🕐 Prashna (Time)' },
];

const DEFAULT_PRASANNA_LIMIT = { dailyLimit: -1, totalLimit: -1, singlePrice: 0 };

// Mirrors astro-mob's Numerology manifest and astro-BE's numerology.service.ts
// — 'profile' and 'compatibility' are the core reports, the rest are the
// category number-checks shipped this pass (see the numerology plan).
const NUMEROLOGY_REPORT_TYPES: { id: string; label: string }[] = [
  { id: 'profile',       label: '📋 Profile Report' },
  { id: 'compatibility', label: '💞 Compatibility' },
  { id: 'marriage',      label: '💍 Marriage' },
  { id: 'wealth',        label: '💰 Wealth' },
  { id: 'lottery',       label: '🎟️ Lottery/Lucky Number' },
  { id: 'vehicle',       label: '🚗 Vehicle Number' },
  { id: 'property',      label: '🏠 Property' },
  { id: 'babyName',      label: '👶 Baby Name' },
  { id: 'business',      label: '🏢 Business' },
  { id: 'mobile',        label: '📱 Mobile Number' },
  { id: 'career',        label: '💼 Career' },
  { id: 'love',          label: '❤️ Love' },
  { id: 'luckyDate',     label: '📅 Lucky Date' },
];

const DEFAULT_NUMEROLOGY_LIMIT = { dailyLimit: -1, totalLimit: -1, singlePrice: 0 };

// Single report type for v1 — a photo → one reading. Kept as a list (not a
// hardcoded string) so a future 'leftHand'/'rightHand' split is just another row.
const KAI_REKHAI_REPORT_TYPES: { id: string; label: string }[] = [
  { id: 'reading', label: '🖐️ Palm Reading' },
];

const DEFAULT_KAI_REKHAI_LIMIT = { dailyLimit: -1, totalLimit: -1, lifetimeLimit: -1, singlePrice: 0 };

// Curated list of likely target countries for regional pricing — an admin
// can only add a country from this list; expand it as new markets are
// targeted. ISO 3166-1 alpha-2 codes, matching astro-BE's countryPricing key.
const COUNTRY_OPTIONS: { code: string; name: string }[] = [
  { code: 'US', name: 'United States' }, { code: 'GB', name: 'United Kingdom' },
  { code: 'CA', name: 'Canada' }, { code: 'AU', name: 'Australia' },
  { code: 'SG', name: 'Singapore' }, { code: 'AE', name: 'UAE' },
  { code: 'MY', name: 'Malaysia' }, { code: 'NZ', name: 'New Zealand' },
  { code: 'DE', name: 'Germany' }, { code: 'FR', name: 'France' },
  { code: 'NL', name: 'Netherlands' }, { code: 'IE', name: 'Ireland' },
  { code: 'SA', name: 'Saudi Arabia' }, { code: 'QA', name: 'Qatar' },
  { code: 'KW', name: 'Kuwait' }, { code: 'ZA', name: 'South Africa' },
  { code: 'LK', name: 'Sri Lanka' }, { code: 'NP', name: 'Nepal' },
  { code: 'BD', name: 'Bangladesh' }, { code: 'MU', name: 'Mauritius' },
];

const CURRENCY_OPTIONS = ['INR', 'USD', 'EUR', 'GBP', 'AUD', 'CAD', 'SGD', 'AED'];

const EMPTY_COUNTRY_OVERRIDE: CountryPriceOverride = {
  price: 0, currency: 'USD', singleJathagamPrice: 0, singlePoruthamPrice: 0,
  prasannaLimits: {}, numerologyLimits: {}, kaiRekhaiLimits: {},
};

const DEFAULT_LIMITS: PlanLimits = {
  // Jathagam
  accessJathagam: true, accessJathagamCreate: false, accessJathagamDetail: true, accessKocharamCompare: false,
  // Porutham
  accessPorutham: false, accessAdvancedMatching: false,
  // Panchangam
  accessPanchangam: true, accessPanchangamCalendar: true, accessMuhurtam: false, accessGocharaChart: false,
  // Home
  accessNallaNeram: true, accessRasiBalan: false, accessVeeduBalan: false,
  // Other
  accessPdfDownload: false, accessReminders: false, accessAiFeatures: false,
  accessPrasannaJothidam: false,
  accessNumerology: false,
  accessKaiRekhai: false,
  accessPanjaPatchi: false,
  // Counts
  jathagamCount: 0, basicPoruthamCount: 0, advancedPoruthamCount: 0,
  muhurtamSearchCount: 0, rasiBalanSearchCount: 0,
  reminderCount: 0, pdfDownloadCount: 0, aiTokensCount: 0,
  advancedMatching: false,
  prasannaLimits: {},
  numerologyLimits: {},
  kaiRekhaiLimits: {},
};

const EMPTY: Omit<Plan, '_id'> = {
  slug: '', name: '', description: '', price: 0, currency: 'INR',
  isFree: false, isActive: true, isPopular: false, sortOrder: 0,
  yearlyEnabled: false, yearlyDiscountPercent: 0,
  limits: { ...DEFAULT_LIMITS },
  singleJathagamPrice: 0, singlePoruthamPrice: 0,
  countryPricing: {},
};

// ─── Display helpers ──────────────────────────────────────────────────────────

function BoolChip({ v }: { v: boolean }) {
  return v
    ? <span className="text-xs font-bold text-green-400 bg-green-400/10 px-2 py-0.5 rounded-full">ON</span>
    : <span className="text-xs font-bold text-white/20 bg-white/5 px-2 py-0.5 rounded-full">OFF</span>;
}

function CountChip({ v }: { v: number }) {
  if (v === -1) return <span className="text-xs font-mono font-bold text-green-400">∞</span>;
  if (v === 0)  return <span className="text-xs font-mono font-bold text-red-400/70">0</span>;
  return <span className="text-xs font-mono font-bold text-white">{v}</span>;
}

// ─── Main page ────────────────────────────────────────────────────────────────

type ApplyMode = 'new_only' | 'all';

// The edit form used to be one long scroll through every setting at once —
// split into tabs grouped by what an admin is actually trying to do (set
// basic details vs. gate screens vs. price a category vs. price a country),
// so each visit only shows what's relevant instead of everything at once.
const TABS = [
  { id: 'details',   label: 'Details',          icon: '📝' },
  { id: 'access',     label: 'Access & Limits',  icon: '🔓' },
  { id: 'pricing',    label: 'Category Pricing', icon: '💵' },
  { id: 'countries',  label: 'Countries',        icon: '🌍' },
] as const;
type TabId = typeof TABS[number]['id'];

export default function PlansPage() {
  const qc = useQueryClient();
  const [form, setForm] = useState<Omit<Plan, '_id'>>(EMPTY);
  const [editId, setEditId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [applyMode, setApplyMode] = useState<ApplyMode>('new_only');
  const [orderedPlans, setOrderedPlans] = useState<Plan[]>([]);

  const { data: plans = [], isLoading } = useQuery<Plan[]>({
    queryKey: ['admin-plans'],
    // /plans/admin (not the public /plans) — returns the raw countryPricing
    // override map so this edit form has the full data to work with.
    queryFn: () => axios.get(`${API}/plans/admin`, { headers: authHeaders() })
      .then(r => (r.data.data ?? []).sort((a: Plan, b: Plan) => a.sortOrder - b.sortOrder)),
  });

  // Sync ordered list whenever the query data refreshes
  useEffect(() => {
    if (plans.length) setOrderedPlans(plans);
  }, [plans]);

  const displayPlans = orderedPlans.length ? orderedPlans : plans;

  const reorderMutation = useMutation({
    mutationFn: async (items: Plan[]) => {
      await Promise.all(
        items.map(({ _id, ...rest }, i) =>
          axios.put(`${API}/plans/${_id}`, { ...rest, sortOrder: i }, { headers: authHeaders() })
        )
      );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-plans'] }),
  });

  function onDragEnd(result: DropResult) {
    if (!result.destination) return;
    const src = result.source.index;
    const dst = result.destination.index;
    if (src === dst) return;
    const reordered = [...displayPlans];
    const [moved] = reordered.splice(src, 1);
    reordered.splice(dst, 0, moved);
    const withOrder = reordered.map((p, i) => ({ ...p, sortOrder: i }));
    setOrderedPlans(withOrder);
    reorderMutation.mutate(withOrder);
  }

  const [saveError, setSaveError] = useState('');
  const [saveVerify, setSaveVerify] = useState('');
  const [countryToAdd, setCountryToAdd] = useState('');
  const [expandedCountry, setExpandedCountry] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('details');

  const save = useMutation({
    mutationFn: async (data: Partial<Plan> & { _id?: string }) => {
      const { _id, limits, ...basicInfo } = data;
      setSaveError('');
      setSaveVerify('');

      if (_id) {
        // 1. Update basic info
        await axios.put(
          `${API}/plans/${_id}`,
          { ...basicInfo, applyMode },
          { headers: authHeaders() },
        );
        // 2. Update limits
        const patchRes = await axios.patch(
          `${API}/plans/${_id}/limits`,
          { ...limits, applyMode },
          { headers: authHeaders() },
        );
        // 3. Verify — show what DB actually saved
        const savedPlan = patchRes.data?.data?.plan ?? patchRes.data?.data;
        if (savedPlan?.limits) {
          const l = savedPlan.limits;
          setSaveVerify(
            `✓ DB saved: jathagam=${l.accessJathagam} | porutham=${l.accessPorutham} | panchangam=${l.accessPanchangam}`
          );
        }
      } else {
        await axios.post(`${API}/plans`, { ...basicInfo, limits }, { headers: authHeaders() });
      }
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-plans'] }); },
    onError: (err: any) => {
      const msg = err?.response?.data?.error ?? err?.message ?? 'Unknown error';
      setSaveError(msg);
    },
  });

  const deactivate = useMutation({
    mutationFn: (id: string) => axios.delete(`${API}/plans/${id}`, { headers: authHeaders() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-plans'] }),
  });

  function openCreate() { setEditId(null); setForm({ ...EMPTY, limits: { ...DEFAULT_LIMITS } }); setApplyMode('new_only'); setSaveError(''); setActiveTab('details'); setOpen(true); }
  function openEdit(p: Plan) { setEditId(p._id); setForm({ ...p, limits: { ...DEFAULT_LIMITS, ...p.limits }, countryPricing: p.countryPricing ?? {} }); setApplyMode('new_only'); setSaveError(''); setActiveTab('details'); setOpen(true); }
  function closeForm() { setOpen(false); setEditId(null); }

  function setLimitField(key: keyof PlanLimits, val: string | boolean) {
    setForm(f => ({ ...f, limits: { ...f.limits, [key]: typeof val === 'boolean' ? val : Number(val) } }));
  }

  function setPrasannaLimitField(categoryId: string, field: 'dailyLimit' | 'totalLimit' | 'singlePrice', val: string) {
    setForm(f => {
      const current = f.limits.prasannaLimits[categoryId] ?? DEFAULT_PRASANNA_LIMIT;
      return {
        ...f,
        limits: {
          ...f.limits,
          prasannaLimits: {
            ...f.limits.prasannaLimits,
            [categoryId]: { ...current, [field]: Number(val) },
          },
        },
      };
    });
  }

  function setNumerologyLimitField(reportType: string, field: 'dailyLimit' | 'totalLimit' | 'singlePrice', val: string) {
    setForm(f => {
      const current = f.limits.numerologyLimits[reportType] ?? DEFAULT_NUMEROLOGY_LIMIT;
      return {
        ...f,
        limits: {
          ...f.limits,
          numerologyLimits: {
            ...f.limits.numerologyLimits,
            [reportType]: { ...current, [field]: Number(val) },
          },
        },
      };
    });
  }

  function setKaiRekhaiLimitField(reportType: string, field: 'dailyLimit' | 'totalLimit' | 'lifetimeLimit' | 'singlePrice', val: string) {
    setForm(f => {
      const current = f.limits.kaiRekhaiLimits[reportType] ?? DEFAULT_KAI_REKHAI_LIMIT;
      return {
        ...f,
        limits: {
          ...f.limits,
          kaiRekhaiLimits: {
            ...f.limits.kaiRekhaiLimits,
            [reportType]: { ...current, [field]: Number(val) },
          },
        },
      };
    });
  }

  // ── Country pricing overrides ──────────────────────────────────────────────

  function addCountryOverride(code: string) {
    setForm(f => ({
      ...f,
      countryPricing: { ...f.countryPricing, [code]: { ...EMPTY_COUNTRY_OVERRIDE } },
    }));
  }

  function removeCountryOverride(code: string) {
    setForm(f => {
      const next = { ...f.countryPricing };
      delete next[code];
      return { ...f, countryPricing: next };
    });
  }

  function setCountryField(code: string, field: keyof CountryPriceOverride, val: string) {
    setForm(f => ({
      ...f,
      countryPricing: {
        ...f.countryPricing,
        [code]: { ...f.countryPricing?.[code], [field]: field === 'currency' ? val : Number(val) },
      },
    }));
  }

  function setCountryCategoryPrice(
    code: string, kind: 'prasannaLimits' | 'numerologyLimits' | 'kaiRekhaiLimits', categoryId: string, val: string,
  ) {
    setForm(f => {
      const current = f.countryPricing?.[code] ?? { ...EMPTY_COUNTRY_OVERRIDE };
      return {
        ...f,
        countryPricing: {
          ...f.countryPricing,
          [code]: {
            ...current,
            [kind]: { ...current[kind], [categoryId]: { singlePrice: Number(val) } },
          },
        },
      };
    });
  }

  // Toggle all page access fields at once
  function setAllPageAccess(v: boolean) {
    const patch: Partial<PlanLimits> = {};
    PAGE_ACCESS_FIELDS.forEach(f => { (patch as any)[f.key] = v; });
    setForm(f => ({ ...f, limits: { ...f.limits, ...patch } }));
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl md:text-2xl font-bold text-white">Subscription Plans</h1>
          <p className="text-white/40 text-xs md:text-sm mt-1 hidden sm:block">
            All limits are live — changes apply instantly. No code needed.
          </p>
        </div>
        <button onClick={openCreate}
          className="flex-shrink-0 px-3 py-2 md:px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium transition-colors">
          + New
        </button>
      </div>

      {reorderMutation.isPending && <p className="text-white/40 text-sm">Saving order…</p>}

      {/* Plan cards */}
      {isLoading ? (
        <p className="text-white/40">Loading…</p>
      ) : (
        <DragDropContext onDragEnd={onDragEnd}>
          <Droppable droppableId="plans" direction="vertical">
            {(provided) => (
              <div className="flex flex-col gap-4 md:grid md:grid-cols-3 md:gap-5" ref={provided.innerRef} {...provided.droppableProps}>
                {displayPlans.map((plan, index) => (
                  <Draggable key={plan._id} draggableId={plan._id} index={index}>
                    {(drag, snapshot) => (
                      <div ref={drag.innerRef} {...drag.draggableProps}
                        style={{ ...drag.draggableProps.style, opacity: snapshot.isDragging ? 0.85 : 1 }}>
                        <div className={`relative bg-white/5 border rounded-2xl p-5 space-y-4 ${
                          plan.isPopular ? 'border-indigo-500/50 ring-1 ring-indigo-500/20' :
                          plan.isActive ? 'border-white/10' : 'border-red-500/20 opacity-50'
                        }`}>
                          {plan.isPopular && (
                            <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                              <span className="bg-indigo-600 text-white text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-wider whitespace-nowrap">
                                ⭐ Most Popular
                              </span>
                            </div>
                          )}

                          {/* Plan header */}
                          <div className="flex items-start justify-between mt-2">
                            <div>
                              <span className="text-[10px] font-mono text-indigo-400 uppercase tracking-widest">{plan.slug}</span>
                              <h3 className="text-lg font-bold text-white leading-tight">{plan.name}</h3>
                              <p className="text-xs text-white/40 mt-0.5">{plan.description}</p>
                            </div>
                            <div className="text-right">
                              {plan.isFree
                                ? <span className="text-green-400 font-bold text-sm">Free</span>
                                : <>
                                    <span className="text-white font-bold">₹{plan.price}<span className="text-white/30 text-xs">/mo</span></span>
                                    {plan.yearlyEnabled && (
                                      <div className="text-[10px] text-emerald-400 font-semibold mt-0.5">
                                        🗓 +Yearly {plan.yearlyDiscountPercent > 0 ? `(${plan.yearlyDiscountPercent}% off)` : ''}
                                      </div>
                                    )}
                                  </>
                              }
                            </div>
                          </div>

                          {/* Access summary — chips */}
                          <div className="border-t border-white/10 pt-3">
                            <p className="text-[10px] font-semibold text-white/25 uppercase tracking-widest mb-2">Screen Access</p>
                            <div className="flex flex-wrap gap-1.5">
                              {PAGE_ACCESS_FIELDS.map(({ key, label }) => (
                                <span key={key} className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                                  !!plan.limits[key]
                                    ? 'bg-green-500/15 text-green-400 border border-green-500/20'
                                    : 'bg-white/5 text-white/20 border border-white/5'
                                }`}>
                                  {label}
                                </span>
                              ))}
                            </div>
                          </div>

                          {/* Counts — compact grid */}
                          <div className="border-t border-white/10 pt-3 grid grid-cols-2 gap-x-3 gap-y-1">
                            {COUNT_FIELDS.map(({ key, label }) => (
                              <div key={key} className="flex justify-between items-center text-xs">
                                <span className="text-white/40 truncate pr-1">{label}</span>
                                <CountChip v={plan.limits[key] as number} />
                              </div>
                            ))}
                          </div>

                          {/* Actions */}
                          <div className="flex gap-2 pt-1 items-center">
                            <div {...drag.dragHandleProps}
                              className="px-2 py-1.5 text-white/20 hover:text-white/60 cursor-grab active:cursor-grabbing transition-colors text-lg select-none"
                              title="Drag to reorder">⠿</div>
                            <button onClick={() => openEdit(plan)}
                              className="flex-1 py-2 bg-indigo-600/20 hover:bg-indigo-600/40 text-indigo-300 rounded-lg text-xs font-semibold transition-colors">
                              Edit Limits
                            </button>
                            {!plan.isFree && plan.isActive && (
                              <button onClick={() => deactivate.mutate(plan._id)}
                                className="px-3 py-2 bg-red-500/10 hover:bg-red-500/25 text-red-400 rounded-lg text-xs transition-colors">
                                Off
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </Draggable>
                ))}
                {provided.placeholder}
              </div>
            )}
          </Droppable>
        </DragDropContext>
      )}

      {/* ── Edit / Create modal ── */}
      {open && (
        <div className="fixed inset-0 bg-black/75 flex items-end md:items-center justify-center z-50 md:p-4">
          <div className="bg-gray-900 border border-white/10 rounded-t-2xl md:rounded-2xl w-full md:max-w-2xl flex flex-col h-[95vh] md:max-h-[92vh]">

            {/* Fixed header */}
            <div className="flex-shrink-0 flex items-center justify-between px-4 md:px-6 py-4 border-b border-white/10 rounded-t-2xl">
              <h2 className="text-base font-bold text-white">{editId ? 'Edit Plan' : 'New Plan'}</h2>
              <button onClick={closeForm} className="text-white/40 hover:text-white text-xl leading-none w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white/10 transition-colors">✕</button>
            </div>

            {/* Tab bar — pinned, doesn't scroll with the content below it */}
            <div className="flex-shrink-0 flex gap-1 px-4 md:px-6 pt-3 border-b border-white/10 overflow-x-auto">
              {TABS.map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-t-lg border-b-2 transition-colors whitespace-nowrap ${
                    activeTab === tab.id
                      ? 'text-white border-indigo-500 bg-white/5'
                      : 'text-white/40 border-transparent hover:text-white/70'
                  }`}
                >
                  <span>{tab.icon}</span> {tab.label}
                </button>
              ))}
            </div>

            {/* Scrollable body */}
            <div className="overflow-y-auto flex-1 px-4 md:px-6 py-4 space-y-4">
              {activeTab === 'details' && (<>
              {/* Basic info */}
              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: 'Slug', key: 'slug', placeholder: 'pro', disabled: !!editId },
                  { label: 'Name', key: 'name', placeholder: 'Pro' },
                ].map(f => (
                  <div key={f.key}>
                    <label className="text-xs text-white/50 block mb-1">{f.label}</label>
                    <input value={(form as any)[f.key]} disabled={f.disabled}
                      onChange={e => setForm(prev => ({ ...prev, [f.key]: e.target.value }))}
                      className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white disabled:opacity-40"
                      placeholder={f.placeholder} />
                  </div>
                ))}
              </div>

              <div>
                <label className="text-xs text-white/50 block mb-1">Description</label>
                <input value={form.description}
                  onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                  className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
                  placeholder="For regular users…" />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-white/50 block mb-1">Monthly Price (₹)</label>
                  <input type="number" value={form.price}
                    onChange={e => setForm(f => ({ ...f, price: +e.target.value }))}
                    className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white" />
                </div>
                <div>
                  <label className="text-xs text-white/50 block mb-1">Sort Order</label>
                  <input type="number" value={form.sortOrder}
                    onChange={e => setForm(f => ({ ...f, sortOrder: +e.target.value }))}
                    className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white" />
                </div>
              </div>

              {/* Yearly billing */}
              <div className="border border-white/10 rounded-xl p-4 space-y-3">
                <label className="flex items-center justify-between cursor-pointer select-none">
                  <div>
                    <p className="text-sm font-medium text-white">Enable Yearly Billing</p>
                    <p className="text-xs text-white/40 mt-0.5">Users can toggle Monthly / Yearly on the app</p>
                  </div>
                  <div
                    onClick={() => setForm(f => ({ ...f, yearlyEnabled: !f.yearlyEnabled }))}
                    className={`w-10 h-[22px] rounded-full transition-all duration-200 relative border cursor-pointer ${form.yearlyEnabled ? 'bg-indigo-500 border-indigo-400' : 'bg-white/15 border-white/20'}`}>
                    <div className={`absolute top-[3px] w-4 h-4 rounded-full shadow-sm transition-transform duration-200 ${form.yearlyEnabled ? 'translate-x-5 bg-white' : 'translate-x-[3px] bg-white/80'}`} />
                  </div>
                </label>
                {form.yearlyEnabled && (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="text-xs text-white/50 block mb-1">Discount % <span className="text-white/30">(e.g. 20 = 20% off)</span></label>
                      <input type="number" min={0} max={80} value={form.yearlyDiscountPercent ?? 0}
                        onChange={e => setForm(f => ({ ...f, yearlyDiscountPercent: +e.target.value }))}
                        className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white" />
                    </div>
                    <div className="flex flex-col justify-end pb-2">
                      <p className="text-xs text-white/40">Yearly price preview</p>
                      <p className="text-lg font-bold text-emerald-400">
                        ₹{Math.round(form.price * 12 * (1 - (form.yearlyDiscountPercent ?? 0) / 100))}<span className="text-white/30 text-xs">/yr</span>
                      </p>
                      <p className="text-[10px] text-white/30">≈ ₹{Math.round(form.price * (1 - (form.yearlyDiscountPercent ?? 0) / 100))}/mo</p>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-5">
                <label className="flex items-center gap-2 cursor-pointer text-sm text-white/60 select-none">
                  <input type="checkbox" checked={form.isFree}
                    onChange={e => setForm(f => ({ ...f, isFree: e.target.checked }))}
                    className="accent-indigo-500 w-4 h-4" />
                  Free plan
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-sm text-white/60 select-none">
                  <input type="checkbox" checked={form.isPopular}
                    onChange={e => setForm(f => ({ ...f, isPopular: e.target.checked }))}
                    className="accent-indigo-500 w-4 h-4" />
                  ⭐ Most Popular
                </label>
              </div>

              {/* ── Pay-per-item pricing (one-off purchases beyond the plan limit) ── */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-white/50 block mb-1">Single Jathagam Price (₹) <span className="text-white/30">— 0 = not offered</span></label>
                  <input type="number" value={form.singleJathagamPrice ?? 0}
                    onChange={e => setForm(f => ({ ...f, singleJathagamPrice: +e.target.value }))}
                    className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white" />
                </div>
                <div>
                  <label className="text-xs text-white/50 block mb-1">Single Porutham Price (₹) <span className="text-white/30">— 0 = not offered</span></label>
                  <input type="number" value={form.singlePoruthamPrice ?? 0}
                    onChange={e => setForm(f => ({ ...f, singlePoruthamPrice: +e.target.value }))}
                    className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white" />
                </div>
              </div>

              </>)}

              {activeTab === 'access' && (<>
              {/* ── Screen Access (grouped by section) ── */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-white/60 uppercase tracking-wider">Screen Access</p>
                  <div className="flex gap-2">
                    <button onClick={() => setAllPageAccess(true)}
                      className="text-[11px] text-green-400 bg-green-400/10 px-2 py-0.5 rounded hover:bg-green-400/20 transition-colors">
                      Enable All
                    </button>
                    <button onClick={() => setAllPageAccess(false)}
                      className="text-[11px] text-red-400 bg-red-400/10 px-2 py-0.5 rounded hover:bg-red-400/20 transition-colors">
                      Disable All
                    </button>
                  </div>
                </div>

                {ACCESS_SECTIONS.map(section => (
                  <div key={section.title} className="border border-white/10 rounded-xl overflow-hidden">
                    {/* Section header */}
                    <div className="flex items-center justify-between px-3 py-2 bg-white/[0.06]">
                      <span className="text-xs font-semibold text-white/80">{section.icon} {section.title}</span>
                      <div className="flex gap-2">
                        <button
                          onClick={(e) => { e.stopPropagation(); section.fields.forEach(f => setLimitField(f.key, true)); }}
                          className="text-[11px] font-medium text-green-400 bg-green-400/10 hover:bg-green-400/20 px-2 py-0.5 rounded transition-colors">
                          All on
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); section.fields.forEach(f => setLimitField(f.key, false)); }}
                          className="text-[11px] font-medium text-red-400 bg-red-400/10 hover:bg-red-400/20 px-2 py-0.5 rounded transition-colors">
                          All off
                        </button>
                      </div>
                    </div>
                    {/* Section fields */}
                    <div className="divide-y divide-white/[0.06]">
                      {section.fields.map(({ key, label }) => {
                        const on = !!form.limits[key];
                        return (
                          <div
                            key={key}
                            className="flex items-center justify-between px-3 py-3.5 cursor-pointer hover:bg-white/5 select-none group active:bg-white/10"
                            onClick={() => setLimitField(key, !on)}
                          >
                            <span className="text-sm text-white/70 group-hover:text-white transition-colors">{label}</span>
                            <div className={`w-10 h-[22px] rounded-full transition-all duration-200 flex-shrink-0 relative border ${on ? 'bg-indigo-500 border-indigo-400' : 'bg-white/15 border-white/20'}`}>
                              <div className={`absolute top-[3px] w-4 h-4 rounded-full shadow-sm transition-transform duration-200 ${on ? 'translate-x-5 bg-white' : 'translate-x-[3px] bg-white/80'}`} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* ── Usage Counts ── */}
              <div className="border border-white/10 rounded-xl p-4 space-y-3">
                <p className="text-xs font-semibold text-white/60 uppercase tracking-wider">
                  Usage Counts per Month
                  <span className="ml-2 text-white/30 font-normal normal-case tracking-normal">-1 = unlimited · 0 = blocked</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
                  {COUNT_FIELDS.map(({ key, label, hint }) => (
                    <div key={key} className="flex items-center justify-between gap-2">
                      <label className="text-sm text-white/70 flex-1">
                        {label}
                        {hint && <span className="text-[10px] text-white/25 ml-1">({hint})</span>}
                      </label>
                      <input type="number"
                        value={form.limits[key] as number}
                        onChange={e => setLimitField(key, e.target.value)}
                        className="w-20 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-sm text-white text-right flex-shrink-0" />
                    </div>
                  ))}
                </div>
              </div>

              </>)}

              {activeTab === 'pricing' && (<>
              {/* ── Prasanna Jothidam Limits (per category) ── */}
              <div className="border border-white/10 rounded-xl p-4 space-y-3">
                <p className="text-xs font-semibold text-white/60 uppercase tracking-wider">
                  Prasanna Jothidam Limits
                  <span className="ml-2 text-white/30 font-normal normal-case tracking-normal">-1 = unlimited · 0 = blocked · Total resets monthly</span>
                </p>
                <div className="space-y-2">
                  {PRASANNA_CATEGORIES.map(({ id, label }) => {
                    const v = form.limits.prasannaLimits[id] ?? DEFAULT_PRASANNA_LIMIT;
                    return (
                      <div key={id} className="grid grid-cols-[1fr_auto_auto_auto] gap-2 items-center">
                        <span className="text-sm text-white/70 truncate">{label}</span>
                        <div>
                          <label className="text-[10px] text-white/30 block text-center">Daily</label>
                          <input type="number" value={v.dailyLimit}
                            onChange={e => setPrasannaLimitField(id, 'dailyLimit', e.target.value)}
                            className="w-16 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-sm text-white text-right" />
                        </div>
                        <div>
                          <label className="text-[10px] text-white/30 block text-center">Total/mo</label>
                          <input type="number" value={v.totalLimit}
                            onChange={e => setPrasannaLimitField(id, 'totalLimit', e.target.value)}
                            className="w-16 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-sm text-white text-right" />
                        </div>
                        <div>
                          <label className="text-[10px] text-white/30 block text-center">₹/extra</label>
                          <input type="number" value={v.singlePrice}
                            onChange={e => setPrasannaLimitField(id, 'singlePrice', e.target.value)}
                            className="w-16 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-sm text-white text-right" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* ── Numerology Limits (per report type) ── */}
              <div className="border border-white/10 rounded-xl p-4 space-y-3">
                <p className="text-xs font-semibold text-white/60 uppercase tracking-wider">
                  Numerology Limits
                  <span className="ml-2 text-white/30 font-normal normal-case tracking-normal">-1 = unlimited · 0 = blocked · Total resets monthly</span>
                </p>
                <div className="space-y-2">
                  {NUMEROLOGY_REPORT_TYPES.map(({ id, label }) => {
                    const v = form.limits.numerologyLimits[id] ?? DEFAULT_NUMEROLOGY_LIMIT;
                    return (
                      <div key={id} className="grid grid-cols-[1fr_auto_auto_auto] gap-2 items-center">
                        <span className="text-sm text-white/70 truncate">{label}</span>
                        <div>
                          <label className="text-[10px] text-white/30 block text-center">Daily</label>
                          <input type="number" value={v.dailyLimit}
                            onChange={e => setNumerologyLimitField(id, 'dailyLimit', e.target.value)}
                            className="w-16 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-sm text-white text-right" />
                        </div>
                        <div>
                          <label className="text-[10px] text-white/30 block text-center">Total/mo</label>
                          <input type="number" value={v.totalLimit}
                            onChange={e => setNumerologyLimitField(id, 'totalLimit', e.target.value)}
                            className="w-16 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-sm text-white text-right" />
                        </div>
                        <div>
                          <label className="text-[10px] text-white/30 block text-center">₹/extra</label>
                          <input type="number" value={v.singlePrice}
                            onChange={e => setNumerologyLimitField(id, 'singlePrice', e.target.value)}
                            className="w-16 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-sm text-white text-right" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* ── Kai Rekhai Jothidam Limits ── */}
              <div className="border border-white/10 rounded-xl p-4 space-y-3">
                <p className="text-xs font-semibold text-white/60 uppercase tracking-wider">
                  Kai Rekhai Jothidam Limits
                  <span className="ml-2 text-white/30 font-normal normal-case tracking-normal">-1 = unlimited · 0 = blocked · Total/mo resets monthly · Total (ever) never resets</span>
                </p>
                <div className="space-y-2">
                  {KAI_REKHAI_REPORT_TYPES.map(({ id, label }) => {
                    const v = form.limits.kaiRekhaiLimits[id] ?? DEFAULT_KAI_REKHAI_LIMIT;
                    return (
                      <div key={id} className="grid grid-cols-[1fr_auto_auto_auto_auto] gap-2 items-center">
                        <span className="text-sm text-white/70 truncate">{label}</span>
                        <div>
                          <label className="text-[10px] text-white/30 block text-center">Daily</label>
                          <input type="number" value={v.dailyLimit}
                            onChange={e => setKaiRekhaiLimitField(id, 'dailyLimit', e.target.value)}
                            className="w-16 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-sm text-white text-right" />
                        </div>
                        <div>
                          <label className="text-[10px] text-white/30 block text-center">Total/mo</label>
                          <input type="number" value={v.totalLimit}
                            onChange={e => setKaiRekhaiLimitField(id, 'totalLimit', e.target.value)}
                            className="w-16 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-sm text-white text-right" />
                        </div>
                        <div>
                          <label className="text-[10px] text-white/30 block text-center">Total (ever)</label>
                          <input type="number" value={v.lifetimeLimit ?? -1}
                            onChange={e => setKaiRekhaiLimitField(id, 'lifetimeLimit', e.target.value)}
                            className="w-16 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-sm text-white text-right" />
                        </div>
                        <div>
                          <label className="text-[10px] text-white/30 block text-center">₹/extra</label>
                          <input type="number" value={v.singlePrice}
                            onChange={e => setKaiRekhaiLimitField(id, 'singlePrice', e.target.value)}
                            className="w-16 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-sm text-white text-right" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              </>)}

              {activeTab === 'countries' && (<>
              {/* ── Country Pricing (per-country price + currency overrides) ── */}
              <div className="border border-white/10 rounded-xl p-4 space-y-3">
                <p className="text-xs font-semibold text-white/60 uppercase tracking-wider">
                  Country Pricing
                  <span className="ml-2 text-white/30 font-normal normal-case tracking-normal">
                    No auto-conversion — fill in every price for a country you add
                  </span>
                </p>

                <div className="flex gap-2">
                  <select value={countryToAdd} onChange={e => setCountryToAdd(e.target.value)}
                    className="flex-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white">
                    <option value="">Select a country…</option>
                    {COUNTRY_OPTIONS.filter(c => !form.countryPricing?.[c.code]).map(c => (
                      <option key={c.code} value={c.code}>{c.name} ({c.code})</option>
                    ))}
                  </select>
                  <button
                    onClick={() => { if (countryToAdd) { addCountryOverride(countryToAdd); setExpandedCountry(countryToAdd); setCountryToAdd(''); } }}
                    disabled={!countryToAdd}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-lg text-sm font-medium transition-colors">
                    + Add Country
                  </button>
                </div>

                <div className="space-y-2">
                  {Object.entries(form.countryPricing ?? {}).map(([code, override]) => {
                    const countryName = COUNTRY_OPTIONS.find(c => c.code === code)?.name ?? code;
                    const isExpanded = expandedCountry === code;
                    return (
                      <div key={code} className="border border-white/10 rounded-xl overflow-hidden">
                        <div
                          className="flex items-center justify-between px-3 py-2.5 bg-white/[0.06] cursor-pointer"
                          onClick={() => setExpandedCountry(isExpanded ? null : code)}
                        >
                          <span className="text-sm font-semibold text-white/80">
                            {countryName} <span className="text-white/30 font-mono text-xs">({code})</span>
                            {override.price !== undefined && override.currency && (
                              <span className="ml-2 text-emerald-400 text-xs font-mono">
                                {override.currency} {override.price}/mo
                              </span>
                            )}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              onClick={(e) => { e.stopPropagation(); removeCountryOverride(code); }}
                              className="text-[11px] font-medium text-red-400 bg-red-400/10 hover:bg-red-400/20 px-2 py-0.5 rounded transition-colors">
                              Remove
                            </button>
                            <span className="text-white/40 text-xs">{isExpanded ? '▲' : '▼'}</span>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="p-3 space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="text-xs text-white/50 block mb-1">Currency</label>
                                <select value={override.currency ?? 'USD'}
                                  onChange={e => setCountryField(code, 'currency', e.target.value)}
                                  className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white">
                                  {CURRENCY_OPTIONS.map(cur => <option key={cur} value={cur}>{cur}</option>)}
                                </select>
                              </div>
                              <div>
                                <label className="text-xs text-white/50 block mb-1">Monthly Price</label>
                                <input type="number" value={override.price ?? 0}
                                  onChange={e => setCountryField(code, 'price', e.target.value)}
                                  className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white" />
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="text-xs text-white/50 block mb-1">Single Jathagam Price</label>
                                <input type="number" value={override.singleJathagamPrice ?? 0}
                                  onChange={e => setCountryField(code, 'singleJathagamPrice', e.target.value)}
                                  className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white" />
                              </div>
                              <div>
                                <label className="text-xs text-white/50 block mb-1">Single Porutham Price</label>
                                <input type="number" value={override.singlePoruthamPrice ?? 0}
                                  onChange={e => setCountryField(code, 'singlePoruthamPrice', e.target.value)}
                                  className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white" />
                              </div>
                            </div>

                            {/* Optional per-category price overrides for this country */}
                            <details className="pt-1">
                              <summary className="text-xs text-white/50 cursor-pointer select-none">
                                Advanced: per-category prices for {countryName} (optional — inherits default currency's number if left blank)
                              </summary>
                              <div className="mt-2 space-y-3">
                                <div>
                                  <p className="text-[11px] font-semibold text-white/40 uppercase tracking-wider mb-1">Prasanna Jothidam</p>
                                  <div className="space-y-1.5">
                                    {PRASANNA_CATEGORIES.map(({ id, label }) => (
                                      <div key={id} className="grid grid-cols-[1fr_auto] gap-2 items-center">
                                        <span className="text-xs text-white/60 truncate">{label}</span>
                                        <input type="number"
                                          value={override.prasannaLimits?.[id]?.singlePrice ?? ''}
                                          placeholder="—"
                                          onChange={e => setCountryCategoryPrice(code, 'prasannaLimits', id, e.target.value)}
                                          className="w-20 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-xs text-white text-right" />
                                      </div>
                                    ))}
                                  </div>
                                </div>
                                <div>
                                  <p className="text-[11px] font-semibold text-white/40 uppercase tracking-wider mb-1">Numerology</p>
                                  <div className="space-y-1.5">
                                    {NUMEROLOGY_REPORT_TYPES.map(({ id, label }) => (
                                      <div key={id} className="grid grid-cols-[1fr_auto] gap-2 items-center">
                                        <span className="text-xs text-white/60 truncate">{label}</span>
                                        <input type="number"
                                          value={override.numerologyLimits?.[id]?.singlePrice ?? ''}
                                          placeholder="—"
                                          onChange={e => setCountryCategoryPrice(code, 'numerologyLimits', id, e.target.value)}
                                          className="w-20 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-xs text-white text-right" />
                                      </div>
                                    ))}
                                  </div>
                                </div>
                                <div>
                                  <p className="text-[11px] font-semibold text-white/40 uppercase tracking-wider mb-1">Kai Rekhai Jothidam</p>
                                  <div className="space-y-1.5">
                                    {KAI_REKHAI_REPORT_TYPES.map(({ id, label }) => (
                                      <div key={id} className="grid grid-cols-[1fr_auto] gap-2 items-center">
                                        <span className="text-xs text-white/60 truncate">{label}</span>
                                        <input type="number"
                                          value={override.kaiRekhaiLimits?.[id]?.singlePrice ?? ''}
                                          placeholder="—"
                                          onChange={e => setCountryCategoryPrice(code, 'kaiRekhaiLimits', id, e.target.value)}
                                          className="w-20 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-xs text-white text-right" />
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            </details>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {Object.keys(form.countryPricing ?? {}).length === 0 && (
                    <p className="text-xs text-white/30 italic">No country overrides — everyone pays the default price above.</p>
                  )}
                </div>
              </div>

              </>)}

              {/* ── Apply Mode (only shown when editing existing plan) ── */}
              {editId && (
                <div className="border border-white/10 rounded-xl p-4 space-y-2.5">
                  <p className="text-xs font-semibold text-white/60 uppercase tracking-wider">Who gets these changes?</p>
                  <div className="space-y-2">
                    {([
                      {
                        value: 'new_only',
                        label: 'New subscribers only',
                        desc: 'Existing paid subscribers keep their current limits until their next billing cycle.',
                        icon: '🔒',
                        color: 'border-indigo-500/50 bg-indigo-500/5',
                      },
                      {
                        value: 'all',
                        label: 'Apply to everyone now',
                        desc: 'All active subscribers on this plan get the new limits immediately.',
                        icon: '⚡',
                        color: 'border-amber-500/50 bg-amber-500/5',
                      },
                    ] as { value: ApplyMode; label: string; desc: string; icon: string; color: string }[]).map(opt => (
                      <div
                        key={opt.value}
                        onClick={() => setApplyMode(opt.value)}
                        className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                          applyMode === opt.value ? opt.color : 'border-white/5 hover:border-white/15'
                        }`}
                      >
                        <div className={`mt-0.5 w-4 h-4 rounded-full border-2 flex-shrink-0 flex items-center justify-center ${
                          applyMode === opt.value ? 'border-indigo-400' : 'border-white/20'
                        }`}>
                          {applyMode === opt.value && <div className="w-2 h-2 rounded-full bg-indigo-400" />}
                        </div>
                        <div>
                          <p className="text-sm font-medium text-white">{opt.icon} {opt.label}</p>
                          <p className="text-xs text-white/40 mt-0.5">{opt.desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {saveError && (
                <div className="bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 text-sm text-red-400">
                  ⚠️ Save failed: {saveError}
                </div>
              )}
              {saveVerify && (
                <div className="bg-green-500/10 border border-green-500/30 rounded-xl px-4 py-3 text-sm text-green-400 flex items-center justify-between">
                  <span>{saveVerify}</span>
                  <button onClick={closeForm} className="ml-4 text-white/60 hover:text-white text-xs underline">Close</button>
                </div>
              )}

              {/* Save / Cancel */}
              <div className="flex gap-3 pt-2">
                <button onClick={closeForm}
                  className="flex-1 py-2.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-sm transition-colors">
                  Cancel
                </button>
                <button onClick={() => save.mutate(editId ? { ...form, _id: editId } : form)}
                  disabled={save.isPending || !form.slug || !form.name}
                  className={`flex-1 py-2.5 disabled:opacity-40 text-white rounded-xl text-sm font-semibold transition-colors ${
                    applyMode === 'all'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-indigo-600 hover:bg-indigo-700'
                  }`}>
                  {save.isPending ? 'Saving…' : applyMode === 'all' ? '⚡ Save & Apply Now' : '🔒 Save Plan'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
