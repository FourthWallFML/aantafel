import {
  Ingredient,
  RECIPE_CATEGORIES,
  RecipeCategory,
  StorageCategory,
} from '../types';
import { guessStorageCategory } from './ingredientCategorizer';
import {
  ParsedRecipeResult,
  ParsedStep,
  parseIngredientLine,
} from './recipeTextParser';

export interface ParsedRecipeJsonResult extends ParsedRecipeResult {
  coverImage?: string;
  videoUrl?: string;
  videoTitle?: string;
}

export type RecipeJsonParseOutcome =
  | { ok: true; data: ParsedRecipeJsonResult }
  | { ok: false; error: string };

export const EMPTY_RECIPE_JSON_OBJECT = {
  title: '',
  subtitle: '',
  story: '',
  category: 'Hoofdgerecht',
  prepMinutes: 15,
  cookMinutes: 30,
  servings: 4,
  authorName: '',
  ingredients: [
    {
      isHeader: true,
      name: 'Voor het hoofdgerecht',
    },
    {
      amount: '',
      unit: '',
      name: '',
      preparation: '',
      optional: false,
      storageCategory: 'vers',
    },
    {
      isHeader: true,
      name: 'Voor de afwerking',
    },
    {
      amount: '',
      unit: '',
      name: '',
      preparation: '',
      optional: true,
      storageCategory: 'proviandkast',
    },
  ],
  steps: [
    {
      text: '',
      optional: false,
    },
    {
      text: '',
      optional: true,
    },
  ],
  notes: '',
};

export const EMPTY_RECIPE_JSON_TEMPLATE = JSON.stringify(EMPTY_RECIPE_JSON_OBJECT, null, 2);

const VALID_STORAGE_CATEGORIES: StorageCategory[] = [
  'vers',
  'proviandkast',
  'diepvries',
  'bakkerij',
];

const CATEGORY_ALIASES: Record<string, RecipeCategory> = {
  hoofdgerecht: 'Hoofdgerecht',
  hoofdgerechten: 'Hoofdgerecht',
  main: 'Hoofdgerecht',
  diner: 'Hoofdgerecht',
  voorgerecht: 'Voorgerecht',
  voorgerechten: 'Voorgerecht',
  hapje: 'Voorgerecht',
  starter: 'Voorgerecht',
  soep: 'Soep',
  soepen: 'Soep',
  soup: 'Soep',
  bijgerecht: 'Bijgerecht',
  bijgerechten: 'Bijgerecht',
  salade: 'Bijgerecht',
  side: 'Bijgerecht',
  dessert: 'Dessert',
  desserts: 'Dessert',
  nagerecht: 'Dessert',
  toetje: 'Dessert',
  ontbijt: 'Ontbijt & Brunch',
  brunch: 'Ontbijt & Brunch',
  'ontbijt & brunch': 'Ontbijt & Brunch',
  'ontbijt en brunch': 'Ontbijt & Brunch',
  lunch: 'Ontbijt & Brunch',
  gebak: 'Gebak',
  taart: 'Gebak',
  bakken: 'Gebak',
};

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function resolveCategory(raw: unknown): RecipeCategory {
  if (typeof raw !== 'string') return 'Hoofdgerecht';
  const trimmed = raw.trim();
  if ((RECIPE_CATEGORIES as string[]).includes(trimmed)) {
    return trimmed as RecipeCategory;
  }
  const lower = trimmed.toLowerCase();
  return CATEGORY_ALIASES[lower] || 'Hoofdgerecht';
}

function resolveStorageCategory(
  raw: unknown,
  ingredientName: string,
  ingredientMemory?: Record<string, StorageCategory>
): StorageCategory {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if ((VALID_STORAGE_CATEGORIES as string[]).includes(lower)) {
      return lower as StorageCategory;
    }
    if (lower === 'voorraad' || lower === 'pantry') return 'proviandkast';
    if (lower === 'fresh') return 'vers';
    if (lower === 'freezer' || lower === 'vriezer') return 'diepvries';
    if (lower === 'bakery' || lower === 'brood') return 'bakkerij';
  }
  return guessStorageCategory(ingredientName, ingredientMemory);
}

function toOptionalNumber(val: unknown, min: number, max: number): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'number' ? val : Number(String(val).replace(',', '.').trim());
  if (!Number.isFinite(num)) return null;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

export function looksLikeJsonInput(raw: string): boolean {
  const cleaned = stripCodeFences(raw);
  return (
    (cleaned.startsWith('{') && cleaned.endsWith('}')) ||
    (cleaned.startsWith('[') && cleaned.endsWith(']'))
  );
}

export function parseRecipeJson(
  rawInput: string,
  ingredientMemory?: Record<string, StorageCategory>
): RecipeJsonParseOutcome {
  const cleaned = stripCodeFences(rawInput);
  if (!cleaned) {
    return { ok: false, error: 'Plak eerst een JSON-structuur of kies een .json bestand.' };
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(cleaned);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Ongeldige syntaxis';
    return {
      ok: false,
      error: `Ongeldige JSON-syntaxis: ${detail}. Controleer aanhalingstekens, komma's en accolades.`,
    };
  }

  const warnings: string[] = [];
  let sourceObj: Record<string, unknown> | null = null;

  if (Array.isArray(parsedRaw)) {
    const firstValid = parsedRaw.find((item) => isPlainObject(item));
    if (!firstValid) {
      return {
        ok: false,
        error: 'De JSON-lijst bevat geen geldig receptobject.',
      };
    }
    sourceObj = firstValid;
    if (parsedRaw.length > 1) {
      warnings.push(
        `De JSON bevat ${parsedRaw.length} recepten; alleen het eerste recept wordt nu in het formulier geladen.`
      );
    }
  } else if (isPlainObject(parsedRaw)) {
    if (isPlainObject(parsedRaw.recipe)) {
      sourceObj = parsedRaw.recipe;
    } else if (Array.isArray(parsedRaw.recipes) && isPlainObject(parsedRaw.recipes[0])) {
      sourceObj = parsedRaw.recipes[0];
      if (parsedRaw.recipes.length > 1) {
        warnings.push(
          `De JSON bevat ${parsedRaw.recipes.length} recepten; alleen het eerste recept wordt geladen. Gebruik Beheer → Backup importeren voor meerdere recepten tegelijk.`
        );
      }
    } else {
      sourceObj = parsedRaw;
    }
  }

  if (!sourceObj) {
    return {
      ok: false,
      error: 'De JSON moet een object ({ ... }) of een lijst met een receptobject zijn.',
    };
  }

  const title = String(sourceObj.title ?? sourceObj.titel ?? '').trim().slice(0, 140);
  const subtitle = String(sourceObj.subtitle ?? sourceObj.ondertitel ?? '').trim().slice(0, 220);
  const story = String(
    sourceObj.story ?? sourceObj.geschiedenis ?? sourceObj.verhaal ?? ''
  )
    .trim()
    .slice(0, 3000);
  const category = resolveCategory(sourceObj.category ?? sourceObj.categorie);
  const prepMinutes = toOptionalNumber(
    sourceObj.prepMinutes ?? sourceObj.voorbereiding,
    0,
    1440
  );
  const cookMinutes = toOptionalNumber(
    sourceObj.cookMinutes ?? sourceObj.bereiding,
    0,
    2880
  );
  const servings = toOptionalNumber(
    sourceObj.servings ?? sourceObj.personen ?? sourceObj.porties,
    1,
    100
  );
  const authorName = String(sourceObj.authorName ?? sourceObj.auteur ?? '')
    .trim()
    .slice(0, 100);
  const notes = String(sourceObj.notes ?? sourceObj.opmerkingen ?? sourceObj.tips ?? '')
    .trim()
    .slice(0, 2000);

  // Ingredients (supports objects, header objects, and plain strings)
  const rawIngredients = Array.isArray(sourceObj.ingredients)
    ? sourceObj.ingredients
    : Array.isArray(sourceObj.ingredienten)
    ? sourceObj.ingredienten
    : [];

  const ingredients: Ingredient[] = [];
  rawIngredients.slice(0, 60).forEach((entry, idx) => {
    if (typeof entry === 'string') {
      const parsedLine = parseIngredientLine(entry, ingredientMemory, idx);
      if (parsedLine) ingredients.push(parsedLine);
      return;
    }

    if (!isPlainObject(entry)) return;

    const isHeader =
      Boolean(entry.isHeader) ||
      entry.type === 'header' ||
      (typeof entry.header === 'string' && entry.header.trim().length > 0);

    if (isHeader) {
      const headerName = String(entry.name ?? entry.header ?? entry.title ?? '')
        .trim()
        .slice(0, 150);
      if (!headerName) return;
      ingredients.push({
        id: `ing_hdr_json_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        name: headerName,
        amount: '',
        unit: '',
        preparation: '',
        optional: false,
        isHeader: true,
        storageCategory: 'vers',
      });
      return;
    }

    const name = String(entry.name ?? entry.ingredient ?? entry.naam ?? '').trim().slice(0, 150);
    if (!name) return;

    const rawAmount = entry.amount ?? entry.hoeveelheid ?? '';
    const amount =
      rawAmount === null || rawAmount === undefined ? '' : String(rawAmount).trim().slice(0, 40);
    const unit = String(entry.unit ?? entry.eenheid ?? '').trim().slice(0, 40);
    const preparation = String(entry.preparation ?? entry.voorbereiding ?? '')
      .trim()
      .slice(0, 160);
    const optional = Boolean(entry.optional ?? entry.optioneel);
    const storageCategory = resolveStorageCategory(
      entry.storageCategory ?? entry.categorie,
      name,
      ingredientMemory
    );

    ingredients.push({
      id: `ing_json_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      name,
      amount,
      unit,
      preparation,
      optional,
      isHeader: false,
      storageCategory,
    });
  });

  // Steps (supports { text, optional } objects OR string[] + optionalStepIndices)
  const rawSteps = Array.isArray(sourceObj.steps)
    ? sourceObj.steps
    : Array.isArray(sourceObj.stappen)
    ? sourceObj.stappen
    : [];

  const optionalIdxSet = new Set(
    Array.isArray(sourceObj.optionalStepIndices)
      ? sourceObj.optionalStepIndices
          .map(Number)
          .filter((n) => Number.isInteger(n) && n >= 0 && n < 40)
      : []
  );

  const steps: ParsedStep[] = [];
  rawSteps.slice(0, 40).forEach((entry, idx) => {
    if (typeof entry === 'string') {
      const text = entry.trim().slice(0, 1500);
      if (text) {
        steps.push({ text, optional: optionalIdxSet.has(idx) });
      }
      return;
    }
    if (isPlainObject(entry)) {
      const text = String(entry.text ?? entry.tekst ?? entry.step ?? '')
        .trim()
        .slice(0, 1500);
      if (text) {
        const optional =
          typeof entry.optional === 'boolean'
            ? entry.optional
            : typeof entry.optioneel === 'boolean'
            ? entry.optioneel
            : optionalIdxSet.has(idx);
        steps.push({ text, optional });
      }
    }
  });

  // Optional media links if present
  const coverImage =
    typeof sourceObj.coverImage === 'string' && sourceObj.coverImage.trim().length <= 350000
      ? sourceObj.coverImage.trim()
      : undefined;
  const videoUrl =
    typeof sourceObj.videoUrl === 'string' ? sourceObj.videoUrl.trim().slice(0, 600) : undefined;
  const videoTitle =
    typeof sourceObj.videoTitle === 'string'
      ? sourceObj.videoTitle.trim().slice(0, 160)
      : undefined;

  if (!title) {
    warnings.push('Het veld "title" is nog leeg — vul de titel aan in het formulier.');
  }
  if (ingredients.filter((i) => !i.isHeader).length === 0) {
    warnings.push('Nog geen ingevulde ingrediënten gevonden in de JSON.');
  }
  if (steps.length === 0) {
    warnings.push('Nog geen ingevulde bereidingsstappen gevonden in de JSON.');
  }

  return {
    ok: true,
    data: {
      title,
      subtitle,
      story,
      category,
      prepMinutes,
      cookMinutes,
      servings,
      authorName,
      ingredients,
      steps,
      notes,
      warnings,
      coverImage,
      videoUrl,
      videoTitle,
    },
  };
}
