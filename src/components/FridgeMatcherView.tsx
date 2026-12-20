import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChefHat,
  Plus,
  Search,
  ShoppingBasket,
  X,
} from 'lucide-react';
import { DUTCH_MONTHS } from '../data/belgianSeasonCalendar';
import { Ingredient, Recipe } from '../types';
import {
  buildCookbookIngredientSuggestions,
  matchRecipesToFridge,
} from '../utils/fridgeMatcher';
import { RecipeImage } from './RecipeImage';

interface FridgeMatcherViewProps {
  recipes: Recipe[];
  selectedRecipeIds: Set<string>;
  onOpenRecipe: (recipe: Recipe) => void;
  onStartCookMode: (recipe: Recipe) => void;
  onToggleRecipeOnShopping: (recipe: Recipe) => void;
  onAddMissingIngredientsToShopping: (ingredients: Ingredient[]) => void;
  onBackToCookbook?: () => void;
}

export function FridgeMatcherView({
  recipes,
  selectedRecipeIds,
  onOpenRecipe,
  onStartCookMode,
  onToggleRecipeOnShopping,
  onAddMissingIngredientsToShopping,
  onBackToCookbook,
}: FridgeMatcherViewProps) {
  const currentMonth = new Date().getMonth() + 1;
  const currentMonthLower = DUTCH_MONTHS[currentMonth - 1].full.toLowerCase();

  const [selectedTerms, setSelectedTerms] = useState<string[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [requireAll, setRequireAll] = useState(false);
  const [addedMissingIds, setAddedMissingIds] = useState<Record<string, boolean>>({});

  const { cookbookTop, seasonalNow } = useMemo(
    () => buildCookbookIngredientSuggestions(recipes, currentMonth),
    [recipes, currentMonth]
  );

  const selectedLowerSet = useMemo(
    () => new Set(selectedTerms.map((t) => t.toLowerCase())),
    [selectedTerms]
  );

  const matches = useMemo(
    () => matchRecipesToFridge(recipes, selectedTerms, requireAll),
    [recipes, selectedTerms, requireAll]
  );

  const toggleTerm = (label: string) => {
    const clean = label.trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    setSelectedTerms((prev) => {
      if (prev.some((t) => t.toLowerCase() === lower)) {
        return prev.filter((t) => t.toLowerCase() !== lower);
      }
      return [...prev, clean];
    });
  };

  const handleAddCustomTerm = (e: React.FormEvent) => {
    e.preventDefault();
    const parts = inputValue
      .split(',')
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    if (parts.length === 0) return;

    setSelectedTerms((prev) => {
      const next = [...prev];
      for (const part of parts) {
        if (!next.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
          next.push(part);
        }
      }
      return next;
    });
    setInputValue('');
  };

  const handleAddMissing = (recipeId: string, missing: Ingredient[]) => {
    if (missing.length === 0) return;
    onAddMissingIngredientsToShopping(missing);
    setAddedMissingIds((prev) => ({ ...prev, [recipeId]: true }));
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-zinc-200">
        <div className="space-y-1.5">
          {onBackToCookbook && (
            <button
              type="button"
              onClick={onBackToCookbook}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-950 transition-colors mb-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Terug naar volledig kookboek
            </button>
          )}
          <p className="text-xs font-medium text-[#14532D]">
            Restjes- &amp; koelkastfilter · {recipes.length} familierecepten doorzocht
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold tracking-tight text-zinc-950">
            Wat kook ik met wat ik nog heb?
          </h1>
          <p className="text-sm text-zinc-600 max-w-2xl">
            Vink twee of drie ingrediënten aan die nog in je koelkast liggen (of nu sterk in seizoen zijn) en zie meteen welke recepten uit jullie kookboek het best passen — inclusief wat je eventueel nog moet bijhalen.
          </p>
        </div>

        {selectedTerms.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setSelectedTerms([]);
              setAddedMissingIds({});
            }}
            className="text-xs font-medium text-zinc-600 hover:text-zinc-950 underline underline-offset-4 self-start md:self-auto whitespace-nowrap cursor-pointer"
          >
            Selectie wissen ({selectedTerms.length})
          </button>
        )}
      </div>

      {/* Ingredient Selection Workspace */}
      <section className="bg-white border border-zinc-200 rounded-2xl p-6 sm:p-7 space-y-6">
        {/* Free-type ingredient input */}
        <form onSubmit={handleAddCustomTerm} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Typ ingrediënten uit je koelkast (bv. prei, kip, room, appel)..."
              className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#14532D]"
            />
          </div>
          <button
            type="submit"
            disabled={!inputValue.trim()}
            className="min-h-[44px] px-4 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-xl transition-colors whitespace-nowrap disabled:opacity-45 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Toevoegen
          </button>
        </form>

        {/* Active selected ingredients */}
        {selectedTerms.length > 0 && (
          <div className="pt-1 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-800">
                In mijn koelkast ({selectedTerms.length})
              </span>

              {selectedTerms.length >= 2 && (
                <label className="inline-flex items-center gap-2 text-xs text-zinc-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={requireAll}
                    onChange={(e) => setRequireAll(e.target.checked)}
                    className="rounded border-zinc-300 text-[#14532D] focus:ring-[#14532D]"
                  />
                  <span>Alle gekozen ingrediënten moeten in het recept zitten</span>
                </label>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {selectedTerms.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => toggleTerm(term)}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>{term}</span>
                  <X className="w-3.5 h-3.5 opacity-80" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Quick-Pick Groups */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-zinc-100">
          {/* Group 1: Most used in the user's cookbook */}
          <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-xs font-semibold text-zinc-900">
                Veelgebruikt in jullie kookboek
              </h2>
              <span className="text-[11px] text-zinc-400">Tik om aan te vinken</span>
            </div>
            {cookbookTop.length === 0 ? (
              <p className="text-xs text-zinc-500">
                Voeg recepten toe om hier direct ingrediënten uit jullie kookboek te zien.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {cookbookTop.map((sug) => {
                  const active = selectedLowerSet.has(sug.label.toLowerCase());
                  return (
                    <button
                      key={sug.key}
                      type="button"
                      onClick={() => toggleTerm(sug.label)}
                      className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[#14532D] border-[#14532D] text-white'
                          : 'bg-white border-zinc-200 text-zinc-800 hover:border-zinc-400 hover:bg-zinc-50'
                      }`}
                    >
                      {active && <Check className="w-3 h-3" />}
                      <span>{sug.label}</span>
                      <span
                        className={`text-[11px] tabular-nums ${
                          active ? 'text-white/75' : 'text-zinc-400'
                        }`}
                      >
                        {sug.recipeCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Group 2: Strong in season right now */}
          <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-xs font-semibold text-zinc-900">
                Nu sterk in seizoen ({currentMonthLower})
              </h2>
              <span className="text-[11px] text-[#14532D]">België &amp; West-Europa</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {seasonalNow.slice(0, 14).map((sug) => {
                const active = selectedLowerSet.has(sug.label.toLowerCase());
                return (
                  <button
                    key={sug.key}
                    type="button"
                    onClick={() => toggleTerm(sug.label)}
                    className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#14532D] border-[#14532D] text-white'
                        : 'bg-zinc-50 border-zinc-200 text-zinc-800 hover:border-[#14532D]/50 hover:bg-white'
                    }`}
                  >
                    {active && <Check className="w-3 h-3" />}
                    <span>{sug.label}</span>
                    {sug.recipeCount > 0 && (
                      <span
                        className={`text-[11px] tabular-nums ${
                          active ? 'text-white/75' : 'text-[#14532D]'
                        }`}
                      >
                        {sug.recipeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Matched Recipes Results */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-editorial text-2xl font-semibold text-zinc-950">
            {selectedTerms.length === 0
              ? 'Kies hierboven 1 of meer ingrediënten'
              : `Passende recepten (${matches.length})`}
          </h2>
          {selectedTerms.length > 0 && (
            <span className="text-xs text-zinc-500">
              Gesorteerd op meeste gebruikte restjes en minste extra boodschappen
            </span>
          )}
        </div>

        {selectedTerms.length === 0 ? (
          <div className="bg-white border border-zinc-200 rounded-2xl p-10 text-center space-y-2">
            <p className="font-editorial text-lg font-semibold text-zinc-900">
              Nog geen ingrediënten geselecteerd
            </p>
            <p className="text-sm text-zinc-500 max-w-md mx-auto">
              Tik hierboven een paar ingrediënten aan uit jullie kookboek of seizoensgroenten van {currentMonthLower}, of typ zelf wat er nog in de koelkast ligt.
            </p>
          </div>
        ) : matches.length === 0 ? (
          <div className="bg-white border border-zinc-200 rounded-2xl p-10 text-center space-y-3">
            <p className="font-editorial text-lg font-semibold text-zinc-900">
              Geen recept gevonden voor deze exacte combinatie
            </p>
            <p className="text-sm text-zinc-500 max-w-md mx-auto">
              {requireAll
                ? 'Zet "Alle gekozen ingrediënten vereist" uit om recepten te zien die minstens één van je ingrediënten gebruiken.'
                : 'Probeer een algemenere term (bv. "ui", "wortel" of "room") of voeg een nieuw recept toe aan het kookboek.'}
            </p>
            {requireAll && (
              <button
                type="button"
                onClick={() => setRequireAll(false)}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-lg cursor-pointer"
              >
                Toon ook gedeeltelijke matches
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {matches.map((match) => {
              const {
                recipe,
                matchedSelectedKeys,
                matchedIngredients,
                missingFreshIngredients,
                missingPantryIngredients,
              } = match;
              const isOnList = selectedRecipeIds.has(recipe.id);
              const missingAlreadyAdded = Boolean(addedMissingIds[recipe.id]);
              const totalMinutes = recipe.prepMinutes + recipe.cookMinutes;

              return (
                <article
                  key={recipe.id}
                  className="bg-white border border-zinc-200 rounded-2xl overflow-hidden flex flex-col hover:border-zinc-300 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onOpenRecipe(recipe)}
                    className="aspect-[16/10] w-full overflow-hidden bg-zinc-100 text-left cursor-pointer"
                  >
                    <RecipeImage
                      src={recipe.coverImage}
                      alt={recipe.title}
                      fallbackTitle={recipe.title}
                      className="w-full h-full object-cover"
                    />
                  </button>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 text-xs text-zinc-500 tabular-nums">
                        <span className="font-semibold text-[#14532D]">
                          {matchedSelectedKeys.length} van {selectedTerms.length} gekozen
                        </span>
                        <span>
                          {recipe.category} · {totalMinutes} min
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenRecipe(recipe)}
                        className="text-left block w-full cursor-pointer"
                      >
                        <h3 className="font-editorial text-xl font-semibold text-zinc-950 hover:text-[#14532D] transition-colors leading-snug">
                          {recipe.title}
                        </h3>
                      </button>

                      {/* Matched vs Missing breakdown */}
                      <div className="pt-2.5 border-t border-zinc-100 space-y-2 text-xs">
                        <div>
                          <span className="font-semibold text-[#14532D]">In huis: </span>
                          <span className="text-zinc-700">
                            {matchedIngredients.map((i) => i.name).join(', ')}
                          </span>
                        </div>

                        {missingFreshIngredients.length === 0 ? (
                          <p className="font-medium text-[#14532D]">
                            Geen extra verse ingrediënten nodig
                            {missingPantryIngredients.length > 0
                              ? ` (${missingPantryIngredients.length} voorraaditems checken)`
                              : '!'}
                          </p>
                        ) : (
                          <div>
                            <span className="font-semibold text-[#92400E]">
                              Nog nodig ({missingFreshIngredients.length} vers):{' '}
                            </span>
                            <span className="text-zinc-600">
                              {missingFreshIngredients
                                .slice(0, 5)
                                .map((i) => i.name)
                                .join(', ')}
                              {missingFreshIngredients.length > 5
                                ? ` +${missingFreshIngredients.length - 5}`
                                : ''}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Card actions */}
                    <div className="pt-3.5 border-t border-zinc-100 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenRecipe(recipe)}
                          className="text-xs font-medium text-zinc-700 hover:text-zinc-950 cursor-pointer"
                        >
                          Bekijk
                        </button>
                        <span aria-hidden="true" className="text-zinc-300 text-xs">
                          ·
                        </span>
                        <button
                          type="button"
                          onClick={() => onStartCookMode(recipe)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#14532D] hover:underline cursor-pointer"
                        >
                          <ChefHat className="w-3.5 h-3.5" />
                          Kookmodus
                        </button>
                      </div>

                      {missingFreshIngredients.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => handleAddMissing(recipe.id, missingFreshIngredients)}
                          disabled={missingAlreadyAdded}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                            missingAlreadyAdded
                              ? 'bg-zinc-100 text-[#14532D]'
                              : 'bg-zinc-100 text-zinc-800 hover:bg-[#14532D] hover:text-white'
                          }`}
                        >
                          {missingAlreadyAdded ? (
                            <>
                              <Check className="w-3 h-3" />
                              Ontbrekende op lijst
                            </>
                          ) : (
                            <>
                              <ShoppingBasket className="w-3 h-3" />
                              +{missingFreshIngredients.length} op lijst
                            </>
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onToggleRecipeOnShopping(recipe)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                            isOnList
                              ? 'bg-[#14532D] text-white'
                              : 'bg-zinc-100 text-zinc-800 hover:bg-zinc-200'
                          }`}
                        >
                          {isOnList ? (
                            <>
                              <Check className="w-3 h-3" />
                              Op lijst
                            </>
                          ) : (
                            <>
                              <Plus className="w-3 h-3" />
                              Boodschappen
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
