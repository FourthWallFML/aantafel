import { useMemo, useState } from 'react';
import { Calendar, Check, Plus, Search } from 'lucide-react';
import {
  BELGIAN_SEASONAL_PRODUCE,
  DUTCH_MONTHS,
  MonthSeasonStrength,
  ProduceKind,
  SEASON_PERIODS,
  SeasonId,
  SeasonStrengthLevel,
  SeasonalProduce,
  getMonthSeasonStrength,
  getSeasonForMonth,
} from '../data/belgianSeasonCalendar';
import { Recipe } from '../types';

interface SeasonTrackerViewProps {
  recipes: Recipe[];
  addedItemNames: Set<string>;
  onAddProduceToShopping: (name: string) => void;
  onOpenRecipe: (recipe: Recipe) => void;
  onToggleRecipeOnShopping: (recipe: Recipe) => void;
  selectedRecipeIds: Set<string>;
}

type KindFilter = 'all' | ProduceKind | 'peak';

interface SeasonalEntry {
  item: SeasonalProduce;
  intensity: 'top' | 'beperkt';
  activeMonthsLabel: string;
  peakMonthsInSeason: number;
  currentMonthStrength: MonthSeasonStrength;
}

const BAR_HEIGHTS = ['h-1.5', 'h-2.5', 'h-3.5'] as const;

function getStrengthBarColor(level: SeasonStrengthLevel, barIndex: number): string {
  if (barIndex >= level) return 'bg-zinc-200';
  if (level === 3) return 'bg-[#14532D]';
  if (level === 2) return 'bg-[#15803D]';
  return 'bg-[#B45309]';
}

function getStrengthTextColor(level: SeasonStrengthLevel): string {
  if (level === 3) return 'text-[#14532D]';
  if (level === 2) return 'text-[#15803D]';
  if (level === 1) return 'text-[#92400E]';
  return 'text-zinc-400';
}

function SeasonStrengthBars({
  level,
  title,
}: {
  level: SeasonStrengthLevel;
  title: string;
}) {
  return (
    <span
      className="inline-flex items-end gap-[2px] h-3.5 shrink-0"
      title={title}
      aria-label={title}
      role="img"
    >
      {BAR_HEIGHTS.map((heightClass, idx) => (
        <span
          key={heightClass}
          className={`w-[3px] rounded-[1px] transition-colors ${heightClass} ${getStrengthBarColor(
            level,
            idx
          )}`}
        />
      ))}
    </span>
  );
}

export function SeasonTrackerView({
  recipes,
  addedItemNames,
  onAddProduceToShopping,
  onOpenRecipe,
  onToggleRecipeOnShopping,
  selectedRecipeIds,
}: SeasonTrackerViewProps) {
  const currentMonth = new Date().getMonth() + 1;
  const currentMonthMeta = DUTCH_MONTHS[currentMonth - 1];
  const currentMonthLower = currentMonthMeta.full.toLowerCase();
  const currentMonthShortLower = currentMonthMeta.short.toLowerCase();
  const currentSeasonId = getSeasonForMonth(currentMonth);
  const [selectedSeasonId, setSelectedSeasonId] = useState<SeasonId>(currentSeasonId);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [search, setSearch] = useState('');

  const seasonMeta =
    SEASON_PERIODS.find((s) => s.id === selectedSeasonId) || SEASON_PERIODS[0];
  const currentSeasonMeta =
    SEASON_PERIODS.find((s) => s.id === currentSeasonId) || SEASON_PERIODS[0];

  const seasonalItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const months = seasonMeta.months;
    const isViewingCurrentSeason = selectedSeasonId === currentSeasonId;

    return BELGIAN_SEASONAL_PRODUCE.map((item) => {
      const peakInSeason = months.filter((m) => item.peakMonths.includes(m));
      const limitedInSeason = months.filter(
        (m) => !item.peakMonths.includes(m) && item.limitedMonths.includes(m)
      );
      const isPeak = peakInSeason.length > 0;
      const isLimited = !isPeak && limitedInSeason.length > 0;

      if (!isPeak && !isLimited) return null;
      if (kindFilter === 'peak' && !isPeak) return null;
      if ((kindFilter === 'groente' || kindFilter === 'fruit') && item.kind !== kindFilter) {
        return null;
      }
      if (q && !item.name.toLowerCase().includes(q) && !item.tip.toLowerCase().includes(q)) {
        return null;
      }

      const relevantMonths = isPeak ? peakInSeason : limitedInSeason;
      const activeMonthsLabel =
        relevantMonths.length === 3
          ? 'Hele seizoen'
          : relevantMonths.map((m) => DUTCH_MONTHS[m - 1].short).join(', ');

      return {
        item,
        intensity: isPeak ? ('top' as const) : ('beperkt' as const),
        activeMonthsLabel,
        peakMonthsInSeason: peakInSeason.length,
        currentMonthStrength: getMonthSeasonStrength(item, currentMonth),
      };
    })
      .filter((entry): entry is SeasonalEntry => entry !== null)
      .sort((a, b) => {
        if (isViewingCurrentSeason && b.currentMonthStrength.level !== a.currentMonthStrength.level) {
          return b.currentMonthStrength.level - a.currentMonthStrength.level;
        }
        if (a.intensity !== b.intensity) return a.intensity === 'top' ? -1 : 1;
        if (b.peakMonthsInSeason !== a.peakMonthsInSeason) {
          return b.peakMonthsInSeason - a.peakMonthsInSeason;
        }
        if (b.currentMonthStrength.level !== a.currentMonthStrength.level) {
          return b.currentMonthStrength.level - a.currentMonthStrength.level;
        }
        return a.item.name.localeCompare(b.item.name, 'nl');
      });
  }, [seasonMeta, selectedSeasonId, currentSeasonId, currentMonth, kindFilter, search]);

  const vegetables = useMemo(
    () => seasonalItems.filter((e) => e.item.kind === 'groente'),
    [seasonalItems]
  );
  const fruits = useMemo(
    () => seasonalItems.filter((e) => e.item.kind === 'fruit'),
    [seasonalItems]
  );

  const peakCount = useMemo(
    () =>
      BELGIAN_SEASONAL_PRODUCE.filter((p) =>
        seasonMeta.months.some((m) => p.peakMonths.includes(m))
      ).length,
    [seasonMeta]
  );

  const currentMonthHighCount = useMemo(
    () =>
      BELGIAN_SEASONAL_PRODUCE.filter(
        (p) => getMonthSeasonStrength(p, currentMonth).level >= 2
      ).length,
    [currentMonth]
  );

  // Match user's own cookbook recipes containing seasonal produce for the selected 3-month season
  const matchingRecipes = useMemo(() => {
    const activeSeasonal = BELGIAN_SEASONAL_PRODUCE.filter((p) =>
      seasonMeta.months.some((m) => p.peakMonths.includes(m))
    );

    return recipes
      .map((recipe) => {
        const matchedProduce = new Set<string>();
        for (const ing of recipe.ingredients) {
          if (ing.isHeader) continue;
          const lower = ing.name.toLowerCase();
          for (const prod of activeSeasonal) {
            if (prod.recipeKeywords.some((kw) => lower.includes(kw))) {
              matchedProduce.add(prod.name.split(' (')[0]);
            }
          }
        }
        return {
          recipe,
          matchedProduce: Array.from(matchedProduce),
        };
      })
      .filter((entry) => entry.matchedProduce.length > 0)
      .sort((a, b) => b.matchedProduce.length - a.matchedProduce.length);
  }, [recipes, seasonMeta]);

  const renderList = (title: string, entries: SeasonalEntry[]) => (
    <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 bg-zinc-50 border-b border-zinc-200 flex items-baseline justify-between gap-2">
        <h2 className="font-editorial text-lg font-semibold text-zinc-950">{title}</h2>
        <span className="font-mono text-xs text-zinc-500 tabular-nums">
          {entries.length} soorten
        </span>
      </div>

      {entries.length === 0 ? (
        <p className="p-6 text-sm text-zinc-500 text-center">
          Geen items voor dit filter in {seasonMeta.inPhrase}.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-100">
          {entries.map(({ item, activeMonthsLabel, currentMonthStrength }) => {
            const cleanShortName = item.name.split(' (')[0];
            const isAdded = addedItemNames.has(cleanShortName.toLowerCase());
            const strengthLabel =
              currentMonthStrength.level === 0
                ? `Niet in ${currentMonthShortLower}`
                : `${currentMonthStrength.shortLabel} in ${currentMonthShortLower}`;
            const strengthTooltip = `${currentMonthStrength.label} in ${currentMonthLower} (${currentMonthStrength.level}/3)`;

            return (
              <li
                key={item.id}
                className="px-4 py-2.5 flex items-start justify-between gap-3 hover:bg-zinc-50/70 transition-colors"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-sm font-semibold text-zinc-900">{item.name}</span>
                    <span
                      className="inline-flex items-center gap-1.5"
                      title={strengthTooltip}
                    >
                      <SeasonStrengthBars
                        level={currentMonthStrength.level}
                        title={strengthTooltip}
                      />
                      <span
                        className={`text-[11px] font-medium whitespace-nowrap ${getStrengthTextColor(
                          currentMonthStrength.level
                        )}`}
                      >
                        {strengthLabel}
                      </span>
                    </span>
                    <span className="text-[11px] text-zinc-400">({activeMonthsLabel})</span>
                  </div>
                  <p className="text-xs text-zinc-500 leading-5">{item.tip}</p>
                </div>

                <button
                  type="button"
                  onClick={() => onAddProduceToShopping(cleanShortName)}
                  disabled={isAdded}
                  className={`mt-0.5 inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isAdded
                      ? 'bg-zinc-100 text-[#14532D]'
                      : 'bg-zinc-100 text-zinc-800 hover:bg-[#14532D] hover:text-white'
                  }`}
                >
                  {isAdded ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                  {isAdded ? 'Op lijst' : 'Lijst'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-zinc-200">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#14532D]">
            Seizoenskalender België &amp; West-Europa · {seasonMeta.monthsLabel}
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold tracking-tight text-zinc-950">
            Groenten &amp; fruit in {seasonMeta.inPhrase}
          </h1>
          <p className="text-sm text-zinc-600 max-w-2xl">
            Bekijk per seizoen van drie maanden wat lokaal in seizoen is in België en West-Europa, zie meteen hoe sterk elk product in {currentMonthLower} in seizoen is en zet ingrediënten met één klik op je boodschappenlijst.
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs text-zinc-500 tabular-nums shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-[#14532D]" />
            {selectedSeasonId === currentSeasonId
              ? `${currentMonthHighCount} op top in ${currentMonthLower}`
              : `${peakCount} volop in ${seasonMeta.inPhrase}`}
          </span>
          {selectedSeasonId !== currentSeasonId && (
            <button
              type="button"
              onClick={() => setSelectedSeasonId(currentSeasonId)}
              className="text-[#14532D] font-medium hover:underline whitespace-nowrap cursor-pointer"
            >
              Huidig seizoen ({currentSeasonMeta.label})
            </button>
          )}
        </div>
      </div>

      {/* 4-Season (3-Month Period) Selector Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 p-1.5 bg-white border border-zinc-200 rounded-xl">
        {SEASON_PERIODS.map((period) => {
          const isActive = period.id === selectedSeasonId;
          const isCurrent = period.id === currentSeasonId;
          return (
            <button
              key={period.id}
              type="button"
              onClick={() => setSelectedSeasonId(period.id)}
              className={`py-2.5 px-3.5 text-left rounded-lg transition-colors cursor-pointer flex items-baseline justify-between gap-2 ${
                isActive
                  ? 'bg-[#14532D] text-white'
                  : isCurrent
                    ? 'bg-zinc-100 text-zinc-950 hover:bg-zinc-200'
                    : 'text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950'
              }`}
            >
              <span className="text-sm font-semibold whitespace-nowrap">
                {period.label}
                {isCurrent && !isActive ? ' ·' : ''}
              </span>
              <span
                className={`text-xs whitespace-nowrap ${
                  isActive ? 'text-white/80' : 'text-zinc-500'
                }`}
              >
                {period.shortRange}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter & Search Toolbar */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-zinc-100 rounded-lg self-start">
            {(
              [
                { id: 'all', label: 'Alles' },
                { id: 'peak', label: 'Volop in seizoen' },
                { id: 'groente', label: 'Groenten' },
                { id: 'fruit', label: 'Fruit' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setKindFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  kindFilter === tab.id
                    ? 'bg-white text-zinc-950 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Zoek groente of fruit..."
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-zinc-200 rounded-lg focus:outline-none focus:border-[#14532D]"
            />
          </div>
        </div>

        {/* Current-month strength legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-zinc-500">
          <span className="font-medium text-zinc-700">
            Sterkte voor {currentMonthLower}:
          </span>
          <span className="inline-flex items-center gap-1.5">
            <SeasonStrengthBars level={3} title="Hoogseizoen (3/3)" />
            <span className="text-[#14532D] font-medium">Hoogseizoen</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <SeasonStrengthBars level={2} title="Goed in seizoen (2/3)" />
            <span className="text-[#15803D] font-medium">Goed in seizoen</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <SeasonStrengthBars level={1} title="Beperkt of bewaring (1/3)" />
            <span className="text-[#92400E] font-medium">Beperkt / bewaring</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <SeasonStrengthBars level={0} title={`Niet in ${currentMonthLower} (0/3)`} />
            <span className="text-zinc-400">Niet in {currentMonthShortLower}</span>
          </span>
        </div>
      </div>

      {/* Two-Column Seasonal Produce Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {(kindFilter === 'all' || kindFilter === 'peak' || kindFilter === 'groente') &&
          renderList(`Groenten in ${seasonMeta.inPhrase}`, vegetables)}
        {(kindFilter === 'all' || kindFilter === 'peak' || kindFilter === 'fruit') &&
          renderList(`Fruit in ${seasonMeta.inPhrase}`, fruits)}
      </div>

      {/* Matching Recipes from the Family Cookbook */}
      <section className="pt-4 border-t border-zinc-200 space-y-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-editorial text-xl font-semibold text-zinc-950">
            Passende recepten uit jullie kookboek voor {seasonMeta.inPhrase}
          </h2>
          <span className="text-xs text-zinc-500 tabular-nums">
            {matchingRecipes.length} {matchingRecipes.length === 1 ? 'recept' : 'recepten'}
          </span>
        </div>

        {matchingRecipes.length === 0 ? (
          <p className="text-sm text-zinc-500 bg-white border border-zinc-200 rounded-xl p-6">
            Geen recepten in jullie kookboek bevatten directe seizoensproducten voor{' '}
            {seasonMeta.inPhrase}.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {matchingRecipes.map(({ recipe, matchedProduce }) => {
              const onList = selectedRecipeIds.has(recipe.id);
              return (
                <div
                  key={recipe.id}
                  className="bg-white border border-zinc-200 rounded-xl p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="text-xs text-[#14532D] font-medium">
                      In seizoen: {matchedProduce.join(', ')}
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenRecipe(recipe)}
                      className="font-editorial text-lg font-semibold text-zinc-950 hover:text-[#14532D] text-left transition-colors cursor-pointer"
                    >
                      {recipe.title}
                    </button>
                    <p className="text-xs text-zinc-500">
                      {recipe.category} · Door {recipe.authorName}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-100">
                    <button
                      type="button"
                      onClick={() => onOpenRecipe(recipe)}
                      className="text-xs font-medium text-zinc-600 hover:text-zinc-950 transition-colors cursor-pointer"
                    >
                      Bekijk recept
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleRecipeOnShopping(recipe)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        onList
                          ? 'bg-[#14532D] text-white'
                          : 'bg-zinc-100 text-zinc-800 hover:bg-zinc-200'
                      }`}
                    >
                      {onList ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                      {onList ? 'Op lijst' : 'Boodschappen'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
