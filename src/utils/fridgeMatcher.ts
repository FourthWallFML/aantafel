import {
  BELGIAN_SEASONAL_PRODUCE,
  getMonthSeasonStrength,
} from '../data/belgianSeasonCalendar';
import { Ingredient, Recipe } from '../types';

export interface IngredientSuggestion {
  key: string;
  label: string;
  recipeCount: number;
  inPeakSeasonNow: boolean;
}

export interface FridgeRecipeMatch {
  recipe: Recipe;
  matchedSelectedKeys: string[];
  matchedIngredients: Ingredient[];
  missingFreshIngredients: Ingredient[];
  missingPantryIngredients: Ingredient[];
  optionalMissingIngredients: Ingredient[];
  requiredTotal: number;
  matchPercent: number;
}

const BASIC_PANTRY_EXCLUSIONS = new Set([
  'zout',
  'peper',
  'zwarte peper',
  'peper en zout',
  'zeezout',
  'water',
  'olijfolie',
  'zonnebloemolie',
  'olie',
  'boter',
  'klontje boter',
  'roomboter',
]);

const PREP_ADJECTIVES = new Set([
  'verse',
  'vers',
  'gedroogde',
  'gedroogd',
  'fijn',
  'fijne',
  'grof',
  'grove',
  'grote',
  'groot',
  'kleine',
  'klein',
  'middelgrote',
  'rijpe',
  'biologische',
  'bio',
  'extra',
  'volle',
  'halfvolle',
  'magere',
  'koude',
  'warme',
  'lauwe',
  'geraspte',
  'gesneden',
  'gehakte',
  'gesnipperde',
  'gepelde',
  'geschilde',
  'gekookte',
  'gerookte',
  'gerookt',
  'vloeibare',
  'zachte',
  'harde',
]);

/**
 * Synoniem- en enkelvoud/meervoud-groepen voor Belgische & Nederlandse keukeningrediënten.
 */
const SYNONYM_GROUPS: string[][] = [
  ['ui', 'uien', 'ajuin', 'ajuinen', 'sjalot', 'sjalotten', 'rode ui'],
  ['look', 'knoflook', 'knoflookteentjes', 'teentje look', 'teentjes look'],
  ['witloof', 'witlof', 'grondwitloof'],
  ['spruit', 'spruiten', 'spruitjes'],
  ['wortel', 'wortelen', 'wortels', 'peen'],
  ['aardappel', 'aardappelen', 'aardappels', 'patat', 'patatten', 'krieltjes'],
  ['tomaat', 'tomaten', 'kerstomaat', 'kerstomaten', 'cherrytomaten'],
  ['ei', 'eieren', 'eidooier', 'eidooiers', 'eiwit'],
  ['appel', 'appels', 'appelen', 'jonagold', 'elstar', 'goudrenet'],
  ['peer', 'peren', 'conference'],
  ['paddenstoel', 'paddenstoelen', 'champignon', 'champignons', 'cantharel', 'oesterzwam'],
  ['room', 'slagroom', 'kookroom', 'zure room', 'crème fraîche', 'creme fraiche'],
  ['spek', 'spekjes', 'spekblokjes', 'ontbijtspek', 'bacon'],
  ['rundvlees', 'stoofvlees', 'runderlappen', 'rund'],
  ['kip', 'kipfilet', 'kippendij', 'kippendijen', 'kippenbout'],
  ['kaas', 'parmezaan', 'parmezaanse', 'gruyère', 'gruyere', 'emmental', 'cheddar', 'comté', 'geitenkaas', 'mozzarella'],
  ['boon', 'bonen', 'sperziebonen', 'prinsessenbonen'],
  ['erwt', 'erwten', 'doperwten', 'peultjes'],
  ['selder', 'knolselder', 'bleekselder', 'selderij'],
  ['pompoen', 'hokkaido', 'butternut'],
  ['kool', 'savooikool', 'rodekool', 'rode kool', 'boerenkool', 'witte kool'],
  ['biet', 'bieten', 'rode biet'],
  ['citroen', 'citroensap', 'citroenzeste'],
  ['bier', 'bruin bier', 'trappist', 'abdijbier'],
];

function cleanText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeFridgeTerm(raw: string): string {
  const cleaned = cleanText(raw);
  if (!cleaned) return '';
  const tokens = cleaned
    .split(' ')
    .filter((tok) => tok.length > 1 && !PREP_ADJECTIVES.has(tok));
  return (tokens.join(' ') || cleaned).trim();
}

function getExpandedTerms(term: string): string[] {
  const norm = normalizeFridgeTerm(term);
  if (!norm) return [];
  const results = new Set<string>([norm]);

  // Basic singularization for Dutch plurals (-en, -s, -jes)
  if (norm.endsWith('jes') && norm.length > 5) results.add(norm.slice(0, -3));
  if (norm.endsWith('en') && norm.length > 4) results.add(norm.slice(0, -2));
  if (norm.endsWith('s') && norm.length > 4) results.add(norm.slice(0, -1));

  for (const group of SYNONYM_GROUPS) {
    const cleanedGroup = group.map(cleanText);
    const matchesGroup = cleanedGroup.some(
      (g) => g === norm || norm.includes(g) || g.includes(norm)
    );
    if (matchesGroup) {
      for (const g of cleanedGroup) results.add(g);
    }
  }

  return Array.from(results).filter((t) => t.length >= 2);
}

/**
 * Controleert of een gekozen koelkast-ingrediënt overeenkomt met een receptingrediënt.
 */
export function ingredientMatchesTerm(ingredientName: string, selectedTerm: string): boolean {
  const ingClean = cleanText(ingredientName);
  if (!ingClean) return false;
  const expanded = getExpandedTerms(selectedTerm);
  return expanded.some((candidate) => {
    if (candidate.length <= 2) {
      // Exact word boundary for very short words like "ui" or "ei"
      const re = new RegExp(`\\b${candidate}\\b`, 'i');
      return re.test(ingClean);
    }
    return ingClean.includes(candidate);
  });
}

function capitalizeFirst(str: string): string {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Bouwt suggesties rechtstreeks op basis van de recepten in het familiekookboek,
 * aangevuld met info of ze deze maand sterk in seizoen zijn.
 */
export function buildCookbookIngredientSuggestions(
  recipes: Recipe[],
  currentMonth: number
): {
  cookbookTop: IngredientSuggestion[];
  seasonalNow: IngredientSuggestion[];
} {
  const peakProduce = BELGIAN_SEASONAL_PRODUCE.filter(
    (p) => getMonthSeasonStrength(p, currentMonth).level >= 2
  );

  const isInPeakSeason = (term: string): boolean =>
    peakProduce.some((p) =>
      p.recipeKeywords.some((kw) => ingredientMatchesTerm(term, kw))
    );

  // Count how many recipes use each cleaned ingredient
  const recipeSetsByKey = new Map<string, { label: string; recipeIds: Set<string> }>();

  for (const recipe of recipes) {
    for (const ing of recipe.ingredients) {
      if (ing.isHeader) continue;
      const rawName = ing.name.split('(')[0].trim();
      const norm = normalizeFridgeTerm(rawName);
      if (!norm || norm.length < 2) continue;
      if (BASIC_PANTRY_EXCLUSIONS.has(cleanText(rawName)) || BASIC_PANTRY_EXCLUSIONS.has(norm)) {
        continue;
      }

      // Collapse synonyms into a single canonical suggestion key when possible
      let canonicalKey = norm;
      for (const group of SYNONYM_GROUPS) {
        const cleanedGroup = group.map(cleanText);
        if (cleanedGroup.some((g) => g === norm || (g.length >= 3 && norm.includes(g)))) {
          canonicalKey = cleanedGroup[0];
          break;
        }
      }

      const existing = recipeSetsByKey.get(canonicalKey);
      if (existing) {
        existing.recipeIds.add(recipe.id);
      } else {
        const niceLabel =
          canonicalKey === norm ? capitalizeFirst(rawName) : capitalizeFirst(canonicalKey);
        recipeSetsByKey.set(canonicalKey, {
          label: niceLabel,
          recipeIds: new Set([recipe.id]),
        });
      }
    }
  }

  const cookbookTop: IngredientSuggestion[] = Array.from(recipeSetsByKey.entries())
    .map(([key, info]) => ({
      key,
      label: info.label,
      recipeCount: info.recipeIds.size,
      inPeakSeasonNow: isInPeakSeason(info.label),
    }))
    .sort((a, b) => {
      if (b.recipeCount !== a.recipeCount) return b.recipeCount - a.recipeCount;
      if (a.inPeakSeasonNow !== b.inPeakSeasonNow) return a.inPeakSeasonNow ? -1 : 1;
      return a.label.localeCompare(b.label, 'nl');
    })
    .slice(0, 18);

  const seasonalNow: IngredientSuggestion[] = peakProduce
    .map((prod) => {
      const cleanName = prod.name.split(' (')[0].trim();
      const key = normalizeFridgeTerm(cleanName);
      const count = recipes.filter((r) =>
        r.ingredients.some(
          (i) => !i.isHeader && prod.recipeKeywords.some((kw) => ingredientMatchesTerm(i.name, kw))
        )
      ).length;
      return {
        key,
        label: cleanName,
        recipeCount: count,
        inPeakSeasonNow: true,
      };
    })
    .sort((a, b) => {
      if (b.recipeCount !== a.recipeCount) return b.recipeCount - a.recipeCount;
      return a.label.localeCompare(b.label, 'nl');
    });

  return { cookbookTop, seasonalNow };
}

/**
 * Rangschikt recepten op basis van de ingrediënten die de gebruiker nog in huis heeft.
 */
export function matchRecipesToFridge(
  recipes: Recipe[],
  selectedTerms: string[],
  requireAllSelected: boolean
): FridgeRecipeMatch[] {
  const cleanedSelected = selectedTerms
    .map((t) => t.trim())
    .filter((t) => t.length > 0);

  if (cleanedSelected.length === 0) return [];

  const results: FridgeRecipeMatch[] = [];

  for (const recipe of recipes) {
    const realIngredients = recipe.ingredients.filter((i) => !i.isHeader && i.name.trim().length > 0);
    const matchedSelectedKeys: string[] = [];
    const matchedIngredients: Ingredient[] = [];
    const missingFreshIngredients: Ingredient[] = [];
    const missingPantryIngredients: Ingredient[] = [];
    const optionalMissingIngredients: Ingredient[] = [];

    for (const term of cleanedSelected) {
      if (realIngredients.some((ing) => ingredientMatchesTerm(ing.name, term))) {
        matchedSelectedKeys.push(term);
      }
    }

    if (matchedSelectedKeys.length === 0) continue;
    if (requireAllSelected && matchedSelectedKeys.length < cleanedSelected.length) continue;

    for (const ing of realIngredients) {
      const isMatched = cleanedSelected.some((term) => ingredientMatchesTerm(ing.name, term));
      if (isMatched) {
        matchedIngredients.push(ing);
        continue;
      }
      if (ing.optional) {
        optionalMissingIngredients.push(ing);
        continue;
      }
      const isBasic =
        ing.storageCategory === 'proviandkast' ||
        BASIC_PANTRY_EXCLUSIONS.has(cleanText(ing.name));
      if (isBasic) {
        missingPantryIngredients.push(ing);
      } else {
        missingFreshIngredients.push(ing);
      }
    }

    const requiredNonPantryTotal = matchedIngredients.length + missingFreshIngredients.length;
    const matchPercent =
      requiredNonPantryTotal > 0
        ? Math.round((matchedIngredients.length / requiredNonPantryTotal) * 100)
        : 100;

    results.push({
      recipe,
      matchedSelectedKeys,
      matchedIngredients,
      missingFreshIngredients,
      missingPantryIngredients,
      optionalMissingIngredients,
      requiredTotal: requiredNonPantryTotal,
      matchPercent,
    });
  }

  return results.sort((a, b) => {
    // 1. Prioritize recipes that use up the most of the selected leftover ingredients
    if (b.matchedSelectedKeys.length !== a.matchedSelectedKeys.length) {
      return b.matchedSelectedKeys.length - a.matchedSelectedKeys.length;
    }
    // 2. Fewer missing fresh ingredients needed
    if (a.missingFreshIngredients.length !== b.missingFreshIngredients.length) {
      return a.missingFreshIngredients.length - b.missingFreshIngredients.length;
    }
    // 3. Higher match percentage
    if (b.matchPercent !== a.matchPercent) {
      return b.matchPercent - a.matchPercent;
    }
    return a.recipe.title.localeCompare(b.recipe.title, 'nl');
  });
}
