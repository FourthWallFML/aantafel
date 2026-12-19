import { Ingredient, RecipeCategory, StorageCategory } from '../types';
import { guessStorageCategory } from './ingredientCategorizer';

export interface ParsedStep {
  text: string;
  optional: boolean;
}

export interface ParsedRecipeResult {
  title: string;
  subtitle: string;
  story: string;
  category: RecipeCategory;
  prepMinutes: number | null;
  cookMinutes: number | null;
  servings: number | null;
  authorName: string;
  ingredients: Ingredient[];
  steps: ParsedStep[];
  notes: string;
  warnings: string[];
}

export const SAMPLE_RECIPE_TEXT = `Geroosterde spruitjes met spek en walnoten
Bijgerecht · Voor 4 personen · Voorbereiding: 15 min · Bereiding: 25 min
Recept van: Oma Clara

Dit gerecht stond vroeger elk najaar op tafel zodra de eerste nachtvorst over de spruitjes was gegaan. Door ze kort in de oven te roosteren krijgen ze een licht nootachtige smaak waar zelfs de kleinkinderen dol op zijn.

Ingrediënten
Voor de geroosterde spruitjes:
- 600 g spruitjes, schoongemaakt en gehalveerd
- 150 g gerookt spek, in kleine blokjes gesneden
- 2 el olijfolie
- 1 grote ui, in fijne halve ringen gesneden
- 2 teentjes knoflook, fijngehakt
- Peper en zout, naar smaak

Voor de afwerking:
- 1 el honing
- (50 g walnoten, grof gehakt)
- 1 snufje nootmuskaat (optioneel)

Bereiding
1. Verwarm de oven voor op 200 °C. Bekleed een grote bakplaat met bakpapier zodat de spruitjes niet in één hoop liggen.
2. Meng de gehalveerde spruitjes met de olijfolie, uiringen, knoflook, peper en zout. Verdeel alles gelijkmatig over de bakplaat en strooi de spekblokjes erover.
3. Rooster het geheel 20 tot 25 minuten in de voorverwarmde oven. Schep halverwege één keer om zodat de spruitjes mooi goudbruin karamelliseren.
4. Druppel de honing over de warme spruitjes zodra ze uit de oven komen. Meng voorzichtig door elkaar en breng eventueel extra op smaak met nootmuskaat.
5. (Rooster de walnoten 3 minuten in een droge koekenpan en strooi ze vlak voor het serveren over de schaal.)

Tip: Ook heerlijk met een scheutje balsamicoazijn of geitenkaas erbij.`;

// =============================================================================
// Normalization helpers
// =============================================================================

const UNICODE_FRACTIONS: Record<string, string> = {
  '½': '1/2',
  '¼': '1/4',
  '¾': '3/4',
  '⅓': '1/3',
  '⅔': '2/3',
  '⅛': '1/8',
  '⅜': '3/8',
  '⅝': '5/8',
  '⅞': '7/8',
};

function replaceUnicodeFractions(text: string): string {
  return text.replace(/(\d)?\s*([½¼¾⅓⅔⅛⅜⅝⅞])/g, (_m, whole: string | undefined, frac: string) => {
    const mapped = UNICODE_FRACTIONS[frac] || frac;
    return whole ? `${whole} ${mapped}` : mapped;
  });
}

function stripMarkdownFormatting(line: string): string {
  return line
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/^\s*>\s*/, '')
    .trim();
}

function capitalizeFirst(str: string): string {
  const trimmed = str.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

// =============================================================================
// Duration & Servings extractors
// =============================================================================

function parseDurationMinutes(raw: string): number | null {
  const s = raw.toLowerCase().replace(',', '.').trim();
  if (!s) return null;

  // Pattern like "1u30", "1 u 30 min", "1 uur 15 minuten", "2h 10m"
  const hoursAndMins = s.match(
    /(\d+(?:\.\d+)?)\s*(?:uur|uren|u\.?|hours?|hrs?|h)\s*(?:en\s*)?(\d+)?\s*(?:minuten|minuut|min\.?|m|')?/
  );
  if (hoursAndMins) {
    const hours = Number(hoursAndMins[1]);
    const mins = hoursAndMins[2] ? Number(hoursAndMins[2]) : 0;
    if (Number.isFinite(hours) && Number.isFinite(mins)) {
      const total = Math.round(hours * 60 + mins);
      if (total > 0 && total <= 2880) return total;
    }
  }

  // Range of minutes: "20-25 min", "20 à 30 minuten", "20 tot 25 min"
  const rangeMins = s.match(
    /(\d+)\s*(?:-|–|—|à|tot|to)\s*(\d+)\s*(?:minuten|minuut|min\.?|m\b|')/
  );
  if (rangeMins) {
    const a = Number(rangeMins[1]);
    const b = Number(rangeMins[2]);
    if (Number.isFinite(a) && Number.isFinite(b) && b >= a) {
      return Math.round((a + b) / 2);
    }
  }

  // Single minutes: "30 min", "45 minuten", "25'"
  const singleMins = s.match(/(\d+)\s*(?:minuten|minuut|min\.?|m\b|')/);
  if (singleMins) {
    const m = Number(singleMins[1]);
    if (Number.isFinite(m) && m >= 0 && m <= 2880) return m;
  }

  return null;
}

interface ExtractedMeta {
  servings: number | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  totalMinutes: number | null;
  authorName: string;
  category: RecipeCategory | null;
  consumedEntireLine: boolean;
}

const EXPLICIT_CATEGORY_MAP: Record<string, RecipeCategory> = {
  hoofdgerecht: 'Hoofdgerecht',
  hoofdgerechten: 'Hoofdgerecht',
  'main course': 'Hoofdgerecht',
  main: 'Hoofdgerecht',
  diner: 'Hoofdgerecht',
  avondeten: 'Hoofdgerecht',
  voorgerecht: 'Voorgerecht',
  voorgerechten: 'Voorgerecht',
  hapje: 'Voorgerecht',
  hapjes: 'Voorgerecht',
  starter: 'Voorgerecht',
  appetizer: 'Voorgerecht',
  soep: 'Soep',
  soepen: 'Soep',
  soup: 'Soep',
  bijgerecht: 'Bijgerecht',
  bijgerechten: 'Bijgerecht',
  'side dish': 'Bijgerecht',
  side: 'Bijgerecht',
  salade: 'Bijgerecht',
  dessert: 'Dessert',
  desserts: 'Dessert',
  nagerecht: 'Dessert',
  nagerechten: 'Dessert',
  toetje: 'Dessert',
  ontbijt: 'Ontbijt & Brunch',
  brunch: 'Ontbijt & Brunch',
  'ontbijt & brunch': 'Ontbijt & Brunch',
  'ontbijt en brunch': 'Ontbijt & Brunch',
  breakfast: 'Ontbijt & Brunch',
  lunch: 'Ontbijt & Brunch',
  gebak: 'Gebak',
  taart: 'Gebak',
  taarten: 'Gebak',
  bakken: 'Gebak',
  pastry: 'Gebak',
  baking: 'Gebak',
};

function matchExplicitCategory(text: string): RecipeCategory | null {
  const norm = text
    .toLowerCase()
    .replace(/^(categorie|hoofdstuk|gang|type|soort|category)\s*[:\-]\s*/i, '')
    .trim();
  return EXPLICIT_CATEGORY_MAP[norm] || null;
}

function extractMetadataFromLine(line: string): ExtractedMeta {
  const result: ExtractedMeta = {
    servings: null,
    prepMinutes: null,
    cookMinutes: null,
    totalMinutes: null,
    authorName: '',
    category: null,
    consumedEntireLine: false,
  };

  // Split composite meta lines like "Bijgerecht · Voor 4 personen · Voorbereiding: 15 min · Bereiding: 25 min"
  // or "Voor 6 personen, 2 uur 30 min"
  const segments = line
    .split(
      /\s*(?:\||•|·|▪|,(?=\s*(?:\d|voor|prep|bereid|kook|oven|bak|tijd|ca\.?|±))|\/(?=\s*(?:voor|prep|bereid|kook|oven|bak|tijd|\d+\s*pers)))\s*/i
    )
    .map((s) => s.trim())
    .filter(Boolean);

  let matchedSegments = 0;

  for (const seg of segments) {
    let segMatched = false;

    // Explicit category segment
    const cat = matchExplicitCategory(seg);
    if (cat) {
      result.category = cat;
      segMatched = true;
    }

    // Author / source
    const authorMatch = seg.match(
      /^(?:recept\s+van|van|door|auteur|bron|chef|author|by)\s*[:\-]\s*(.+)$/i
    );
    if (authorMatch && authorMatch[1].trim().length <= 80) {
      result.authorName = authorMatch[1].trim();
      segMatched = true;
    }

    // Servings
    const servingsMatch =
      seg.match(
        /(?:voor|aantal\s+personen|personen|porties|serves|servings|yield)?\s*[:\-]?\s*(?:ca\.?|±|ongeveer)?\s*(\d{1,2})(?:\s*(?:-|–|à|tot)\s*\d{1,2})?\s*(?:personen|pers\.?|porties|mensen|stuks\s*\(porties\)|servings|portions|people)/i
      ) ||
      seg.match(/^(?:aantal\s+personen|personen|porties|serves|servings)\s*[:\-]\s*(\d{1,2})/i);
    if (servingsMatch) {
      const n = Number(servingsMatch[1]);
      if (n >= 1 && n <= 100) {
        result.servings = n;
        segMatched = true;
      }
    }

    // Prep time
    const prepMatch = seg.match(
      /(?:voorbereidingstijd|voorbereiding|voorbereiden|prep(?:\s*time)?)\s*[:\-]?\s*(.+)$/i
    );
    if (prepMatch) {
      const mins = parseDurationMinutes(prepMatch[1]);
      if (mins !== null) {
        result.prepMinutes = mins;
        segMatched = true;
      }
    }

    // Cook / bake / oven time
    const cookMatch = seg.match(
      /(?:bereidingstijd|bereiding|bereiden|kooktijd|baktijd|oventijd|stooftijd|cook(?:\s*time)?|baking\s*time)\s*[:\-]?\s*(.+)$/i
    );
    if (cookMatch && !/voorbereid/i.test(seg)) {
      const mins = parseDurationMinutes(cookMatch[1]);
      if (mins !== null) {
        result.cookMinutes = mins;
        segMatched = true;
      }
    }

    // Total time
    const totalMatch = seg.match(
      /(?:totale\s*tijd|totaal|tijd|klaar\s+in|duur|total(?:\s*time)?)\s*[:\-]?\s*(.+)$/i
    );
    if (totalMatch && !prepMatch && !cookMatch) {
      const mins = parseDurationMinutes(totalMatch[1]);
      if (mins !== null) {
        result.totalMinutes = mins;
        segMatched = true;
      }
    }

    // Bare duration segment if line already has multiple pipe/dot segments (e.g., "4 personen • 30 min")
    if (!segMatched && segments.length >= 2) {
      const bareMins = parseDurationMinutes(seg);
      if (bareMins !== null && seg.length <= 24) {
        if (result.totalMinutes === null) {
          result.totalMinutes = bareMins;
        }
        segMatched = true;
      }
    }

    if (segMatched) matchedSegments++;
  }

  result.consumedEntireLine = segments.length > 0 && matchedSegments === segments.length;
  return result;
}

// =============================================================================
// Section header classification
// =============================================================================

type SectionType = 'ingredients' | 'steps' | 'story' | 'notes' | 'meta';

interface HeaderDetection {
  section: SectionType;
  inlineRemainder: string;
}

function detectSectionHeader(rawLine: string): HeaderDetection | null {
  const cleaned = stripMarkdownFormatting(rawLine)
    .replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\s]+/gu, '')
    .trim();
  if (!cleaned) return null;

  // Never treat a duration metadata line like "Bereiding: 30 min" as a steps section header
  const metaCheck = extractMetadataFromLine(cleaned);
  if (metaCheck.consumedEntireLine && (metaCheck.prepMinutes !== null || metaCheck.cookMinutes !== null || metaCheck.servings !== null)) {
    return null;
  }

  // Ingredients headers (standalone or with "(voor 4 personen)" or ":")
  const ingHeader = cleaned.match(
    /^(?:ingredi[eë]nten|benodigdheden|wat\s+heb\s+je\s+nodig|dit\s+heb\s+je\s+nodig|boodschappen|ingredients|what\s+you\s+need)(?:\s*\([^)]*\))?(?:\s+voor\s+\d+\s*(?:personen|pers\.?|porties))?\s*[:\-]?\s*(.*)$/i
  );
  if (ingHeader) {
    // Only count if remainder is empty or short (not a narrative sentence starting with "Ingrediënten worden...")
    const rem = ingHeader[1].trim();
    if (!rem || rem.length < 40 || /^\d/.test(rem)) {
      return { section: 'ingredients', inlineRemainder: rem };
    }
  }

  // Steps headers
  const stepsHeader = cleaned.match(
    /^(?:bereidingswijze|bereidingsstappen|bereiding|werkwijze|stappen|instructies|zo\s+maak\s+je\s+het|hoe\s+maak\s+je\s+het|aan\s+de\s+slag|klaarmaken|directions|instructions|method|preparation|steps)\s*[:\-]?\s*(.*)$/i
  );
  if (stepsHeader) {
    const rem = stepsHeader[1].trim();
    // Avoid mistaking "Bereiding 45 min" for a section header
    if (rem && parseDurationMinutes(rem) !== null && rem.length <= 25) {
      return null;
    }
    return { section: 'steps', inlineRemainder: rem };
  }

  // Story / history headers
  const storyHeader = cleaned.match(
    /^(?:geschiedenis|verhaal|familieverhaal|achtergrond|inleiding|intro|introductie|over\s+dit\s+(?:gerecht|recept)|story|background)\s*[:\-]?\s*(.*)$/i
  );
  if (storyHeader) {
    return { section: 'story', inlineRemainder: storyHeader[1].trim() };
  }

  // Notes / Tips headers
  const notesHeader = cleaned.match(
    /^(?:tips?|kooktips?|serveertips?|bewaartips?|bewaren|opmerkingen?|notities?|variaties?|extra|chef'?s?\s+tip|notes?)\s*[:\-]?\s*(.*)$/i
  );
  if (notesHeader) {
    const rem = notesHeader[1].trim();
    // Distinguish "Tip: ..." (inline note) vs a random sentence starting with "Extra olijfolie..."
    if (/^extra\b/i.test(cleaned) && !/^extra\s*[:\-]/i.test(cleaned) && cleaned.length > 10) {
      return null;
    }
    return { section: 'notes', inlineRemainder: rem };
  }

  return null;
}

function isIngredientSubheading(line: string, insideIngredientsSection = false): boolean {
  const cleaned = stripMarkdownFormatting(line)
    .replace(/^\s*[-•*▪‣–—]\s*/, '')
    .trim();
  if (!cleaned || cleaned.length > 65) return false;
  // Never treat a line starting with a quantity/number as a subheading
  if (/^(?:ca\.?\s+|±\s*)?(?:\d|½|¼|¾|⅓|⅔)/.test(cleaned)) return false;

  if (
    /^(?:voor\s+(?:de|het|erbij|het\s+serveren)|garnering|afwerking|toppings?|saus|dressing|marinade|deeg|vulling|bodem|glazuur|kruidenmix|erbij|serveren|for\s+the\b).*:?$/i.test(
      cleaned
    ) &&
    !/\d/.test(cleaned)
  ) {
    return true;
  }

  // Inside an explicit Ingrediënten block, any short title ending with ":" (e.g. "Krokante kruimels:", "Spruitjes:", "Kruidenboter:") is a subheading
  if (insideIngredientsSection && /:\s*$/.test(cleaned) && cleaned.length <= 55 && !/[.!?]/.test(cleaned)) {
    return true;
  }

  return false;
}

function cleanSubheadingTitle(line: string): string {
  return capitalizeFirst(
    stripMarkdownFormatting(line)
      .replace(/^\s*[-•*▪‣–—]\s*/, '')
      .replace(/[:\-–—]+\s*$/, '')
      .trim()
  ).slice(0, 150);
}

// =============================================================================
// Unit & Ingredient line parser
// =============================================================================

const UNIT_CANONICAL: Record<string, string> = {
  g: 'g',
  gr: 'g',
  gram: 'g',
  grams: 'g',
  kg: 'kg',
  kilo: 'kg',
  kilogram: 'kg',
  mg: 'mg',
  ml: 'ml',
  milliliter: 'ml',
  cl: 'cl',
  centiliter: 'cl',
  dl: 'dl',
  deciliter: 'dl',
  l: 'l',
  lt: 'l',
  ltr: 'l',
  liter: 'l',
  liters: 'l',
  el: 'el',
  eetl: 'el',
  eetlepel: 'el',
  eetlepels: 'el',
  tbsp: 'el',
  tablespoon: 'el',
  tablespoons: 'el',
  tl: 'tl',
  theel: 'tl',
  theelepel: 'tl',
  theelepels: 'tl',
  tsp: 'tl',
  teaspoon: 'tl',
  teaspoons: 'tl',
  kl: 'kl',
  koffielepel: 'kl',
  koffielepels: 'kl',
  st: 'stuks',
  stuk: 'stuk',
  stuks: 'stuks',
  teen: 'teen',
  tenen: 'tenen',
  teentje: 'teentje',
  teentjes: 'teentjes',
  clove: 'teentje',
  cloves: 'teentjes',
  bol: 'bol',
  bollen: 'bollen',
  takje: 'takje',
  takjes: 'takjes',
  sprig: 'takje',
  sprigs: 'takjes',
  blad: 'blad',
  bladeren: 'bladeren',
  blaadje: 'blaadje',
  blaadjes: 'blaadjes',
  snuf: 'snufje',
  snufje: 'snufje',
  snufjes: 'snufjes',
  snuif: 'snuifje',
  snuifje: 'snuifje',
  snuifjes: 'snuifjes',
  pinch: 'snufje',
  scheut: 'scheut',
  scheutje: 'scheutje',
  scheutjes: 'scheutjes',
  klont: 'klont',
  klontje: 'klontje',
  klontjes: 'klontjes',
  plak: 'plak',
  plakje: 'plakje',
  plakjes: 'plakjes',
  snede: 'snede',
  sneden: 'sneden',
  sneetje: 'sneetje',
  sneetjes: 'sneetjes',
  slice: 'plak',
  slices: 'plakjes',
  schijf: 'schijf',
  schijfje: 'schijfje',
  schijfjes: 'schijfjes',
  blik: 'blik',
  blikje: 'blikje',
  blikken: 'blikken',
  can: 'blik',
  cans: 'blikken',
  pot: 'pot',
  potje: 'potje',
  potjes: 'potjes',
  zak: 'zak',
  zakje: 'zakje',
  zakjes: 'zakjes',
  pak: 'pak',
  pakje: 'pakje',
  pakjes: 'pakjes',
  doos: 'doos',
  doosje: 'doosje',
  doosjes: 'doosjes',
  fles: 'fles',
  flessen: 'flessen',
  flesje: 'flesje',
  flesjes: 'flesjes',
  hand: 'handje',
  handje: 'handje',
  handjes: 'handjes',
  handvol: 'handvol',
  handful: 'handje',
  bos: 'bos',
  bosje: 'bosje',
  bosjes: 'bosjes',
  bussel: 'bussel',
  bunch: 'bosje',
  stronk: 'stronk',
  stronken: 'stronken',
  stengel: 'stengel',
  stengels: 'stengels',
  kop: 'kop',
  kopje: 'kopje',
  kopjes: 'kopjes',
  cup: 'cup',
  cups: 'cups',
  glas: 'glas',
  glazen: 'glazen',
  glaasje: 'glaasje',
  glaasjes: 'glaasjes',
  vel: 'vel',
  vellen: 'vellen',
  rol: 'rol',
  rollen: 'rollen',
  bakje: 'bakje',
  bakjes: 'bakjes',
  schaaltje: 'schaaltje',
  schaaltjes: 'schaaltjes',
  kuipje: 'kuipje',
  kuipjes: 'kuipjes',
  tube: 'tube',
  cm: 'cm',
  oz: 'oz',
  lb: 'lb',
  lbs: 'lb',
};

const UNIT_KEYS_SORTED = Object.keys(UNIT_CANONICAL).sort((a, b) => b.length - a.length);
const UNIT_REGEX_SOURCE = UNIT_KEYS_SORTED.map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

const TRAILING_PREP_REGEX = new RegExp(
  '\\s+(' +
    [
      'in\\s+(?:kleine|fijne|grove|dunne|dikke|gelijke)?\\s*(?:blokjes|reepjes|plakjes|schijfjes|ringen|halve\\s+ringen|stukjes|stukken|partjes|kwarten|julienne)(?:\\s+gesneden)?',
      '(?:(?:fijn|grof)\\s*)?(?:gehakt|gesneden|gesnipperd|geraspt|geperst|geplet|verkruimeld|gemalen)',
      'schoongemaakt(?:\\s+en\\s+[a-zà-ÿ\\s]+)?',
      'geschild(?:\\s+en\\s+[a-zà-ÿ\\s]+)?',
      'ontpit(?:\\s+en\\s+[a-zà-ÿ\\s]+)?',
      'gehalveerd(?:\\s+en\\s+[a-zà-ÿ\\s]+)?',
      'gevierendeeld',
      'uitgelekt(?:\\s+en\\s+afgespoeld)?',
      'op\\s+kamertemperatuur',
      'naar\\s+smaak',
      'gesmolten',
      'losgeklopt',
      'geklopt',
      'geroosterd',
      'gekookt',
      'gewassen(?:\\s+en\\s+gedroogd)?',
      'zonder\\s+vel',
      'zonder\\s+pit(?:ten)?',
    ].join('|') +
    ')\\.?$',
  'i'
);

function detectAndStripOptional(text: string): { cleaned: string; optional: boolean } {
  let s = text.trim();
  let optional = false;

  // Fully wrapped in parentheses: "(50 g walnoten, grof gehakt)"
  if (s.startsWith('(') && s.endsWith(')')) {
    const inner = s.slice(1, -1).trim();
    // Ensure balanced parens so we don't unwrap "(a) en (b)"
    let depth = 0;
    let wrapsEntire = true;
    for (let i = 0; i < s.length - 1; i++) {
      if (s[i] === '(') depth++;
      else if (s[i] === ')') depth--;
      if (depth === 0) {
        wrapsEntire = false;
        break;
      }
    }
    if (wrapsEntire && inner.length > 0) {
      s = inner;
      optional = true;
    }
  }

  // Explicit optional markers in parens or trailing/leading words
  const optionalParenRegex = /\s*\((?:optioneel|facultatief|eventueel|evt\.?|optional|naar\s+keuze|naar\s+wens)\)\s*/gi;
  if (optionalParenRegex.test(s)) {
    s = s.replace(optionalParenRegex, ' ').trim();
    optional = true;
  }

  const leadingOptionalRegex = /^(?:optioneel|facultatief|eventueel|evt\.?|optional)\s*[:\-]?\s+/i;
  if (leadingOptionalRegex.test(s)) {
    s = s.replace(leadingOptionalRegex, '').trim();
    optional = true;
  }

  const trailingOptionalRegex = /(?:,|\s+-|\s+)\s*(?:optioneel|facultatief|optional|naar\s+keuze)\.?$/i;
  if (trailingOptionalRegex.test(s)) {
    s = s.replace(trailingOptionalRegex, '').trim();
    optional = true;
  }

  return { cleaned: s.replace(/\s+/g, ' ').trim(), optional };
}

function splitNameAndPreparation(rawName: string): { name: string; preparation: string } {
  let namePart = rawName.trim().replace(/^van\s+/i, '');
  let prepPart = '';

  // 1. Comma separator: "spruitjes, schoongemaakt en gehalveerd"
  const commaIdx = namePart.indexOf(',');
  if (commaIdx > 0) {
    const before = namePart.slice(0, commaIdx).trim();
    const after = namePart.slice(commaIdx + 1).trim();
    if (before.length >= 2 && after.length >= 2) {
      namePart = before;
      prepPart = after;
    }
  }

  // 2. Dash separator: "wortels - geschild en in plakjes"
  if (!prepPart) {
    const dashMatch = namePart.match(/^(.+?)\s+[–—\-]\s+(.+)$/);
    if (dashMatch && dashMatch[1].trim().length >= 2 && dashMatch[2].trim().length >= 3) {
      namePart = dashMatch[1].trim();
      prepPart = dashMatch[2].trim();
    }
  }

  // 3. Trailing parenthetical preparation (ignore pure weights like "(400 g)")
  if (!prepPart) {
    const parenMatch = namePart.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
    if (parenMatch) {
      const inside = parenMatch[2].trim();
      const isWeightOrVolume = /^\d+(?:[.,]\d+)?\s*(?:g|gr|gram|kg|ml|cl|dl|l|oz|lb)\.?$/i.test(inside);
      if (!isWeightOrVolume && inside.length >= 3) {
        namePart = parenMatch[1].trim();
        prepPart = inside;
      }
    }
  }

  // 4. Trailing Dutch prep phrase without punctuation: "3 teentjes knoflook fijngehakt"
  if (!prepPart) {
    const trailingMatch = namePart.match(TRAILING_PREP_REGEX);
    if (trailingMatch) {
      const candidateName = namePart.slice(0, trailingMatch.index).trim();
      if (candidateName.length >= 2) {
        namePart = candidateName;
        prepPart = trailingMatch[1].trim();
      }
    }
  }

  return {
    name: capitalizeFirst(namePart.replace(/[,;:\-]+$/, '').trim()),
    preparation: prepPart.replace(/^\s*[,;:\-]\s*/, '').replace(/\.$/, '').trim(),
  };
}

export function parseIngredientLine(
  rawLine: string,
  ingredientMemory?: Record<string, StorageCategory>,
  index = 0
): Ingredient | null {
  let line = stripMarkdownFormatting(rawLine)
    .replace(/^\s*(?:[-•*▪‣–—]|☐|☑|✓|✔|\[\s?\]|\d+\))\s*/, '')
    .trim();
  if (!line) return null;

  line = replaceUnicodeFractions(line);

  const { cleaned, optional } = detectAndStripOptional(line);
  line = cleaned;
  if (!line) return null;

  // Strip leading approximate prefixes like "ca.", "ong.", "ongeveer", "±", "~"
  line = line.replace(/^(?:ca\.?|ong\.?|ongeveer|±|~|circa)\s+/i, '').trim();

  let amount = '';
  let unit = '';
  let rest = line;

  // Case A: Starts with a number, fraction, mixed fraction, decimal, or range
  // e.g. "500 g ...", "500g ...", "1 1/2 el ...", "2-3 teentjes ...", "2 à 3 takjes ...", "1,5 l ..."
  const qtyRegex =
    /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?(?:\s*(?:-|–|—|à|tot)\s*\d+(?:[.,]\d+)?)?)\s*(.*)$/i;
  const qtyMatch = rest.match(qtyRegex);

  if (qtyMatch) {
    amount = qtyMatch[1].replace(/\s*(?:–|—)\s*/g, '-').replace(/\s+/g, ' ').trim();
    rest = qtyMatch[2].trim();

    // Check if rest starts with a recognized unit (with optional dot, followed by space or end)
    const unitMatch = rest.match(new RegExp(`^(${UNIT_REGEX_SOURCE})\\.?(?:\\s+|$)(.*)$`, 'i'));
    if (unitMatch) {
      const rawUnit = unitMatch[1].toLowerCase();
      unit = UNIT_CANONICAL[rawUnit] || rawUnit;
      rest = unitMatch[2].trim();
    } else if (/^x\s+/i.test(rest)) {
      // e.g. "2 x 400 g tomatenblokjes" or "3 x eieren"
      rest = rest.replace(/^x\s+/i, '').trim();
    }
  } else {
    // Case B: Written Dutch article + unit ("een snufje zout", "een scheutje olijfolie", "halve citroen")
    const halveMatch = rest.match(/^(?:een\s+)?halve\s+(.+)$/i);
    if (halveMatch) {
      amount = '1/2';
      rest = halveMatch[1].trim();
      const unitMatch = rest.match(new RegExp(`^(${UNIT_REGEX_SOURCE})\\.?(?:\\s+|$)(.*)$`, 'i'));
      if (unitMatch) {
        unit = UNIT_CANONICAL[unitMatch[1].toLowerCase()] || unitMatch[1].toLowerCase();
        rest = unitMatch[2].trim();
      }
    } else {
      const articleUnitMatch = rest.match(
        new RegExp(`^(?:een|wat|flinke?)\\s+(${UNIT_REGEX_SOURCE})\\.?(?:\\s+|$)(.*)$`, 'i')
      );
      if (articleUnitMatch) {
        const rawUnit = articleUnitMatch[1].toLowerCase();
        amount = /^wat$/i.test(rest) ? '' : '1';
        unit = UNIT_CANONICAL[rawUnit] || rawUnit;
        rest = articleUnitMatch[2].trim();
      } else {
        // Bare unit at start: "snufje zout", "handje peterselie"
        const bareUnitMatch = rest.match(
          /^(snufje|snuifje|snuf|scheutje|scheut|handje|handvol|klontje|takje|blaadje)\s+(.+)$/i
        );
        if (bareUnitMatch) {
          amount = '1';
          unit = UNIT_CANONICAL[bareUnitMatch[1].toLowerCase()] || bareUnitMatch[1].toLowerCase();
          rest = bareUnitMatch[2].trim();
        }
      }
    }
  }

  // Handle "1 blik (400 g) tomatenblokjes" where parenthetical weight sits right after unit
  if (unit && /^\([^)]+\)\s+/.test(rest)) {
    const leadParen = rest.match(/^\(([^)]+)\)\s+(.+)$/);
    if (leadParen) {
      const inside = leadParen[1].trim();
      rest = `${leadParen[2].trim()} (${inside})`;
    }
  }

  // If unit swallowed the whole string (e.g. "2 stuks" without name), restore
  if (!rest && unit) {
    rest = unit;
    unit = '';
  }

  const { name, preparation } = splitNameAndPreparation(rest);
  if (!name) return null;

  return {
    id: `ing_parsed_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 5)}`,
    name: name.slice(0, 150),
    amount: amount.slice(0, 40),
    unit: unit.slice(0, 40),
    preparation: preparation.slice(0, 160),
    optional,
    storageCategory: guessStorageCategory(name, ingredientMemory),
  };
}

// =============================================================================
// Heuristic line classifier (for headerless texts)
// =============================================================================

function isBareQuantityLine(line: string): boolean {
  const s = replaceUnicodeFractions(stripMarkdownFormatting(line)).trim();
  return new RegExp(
    `^(?:ca\\.?\\s*)?(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?(?:\\s*-\\s*\\d+)?)\\s*(?:${UNIT_REGEX_SOURCE})?\\.?$`,
    'i'
  ).test(s);
}

function looksLikeIngredientLine(rawLine: string): boolean {
  const s = replaceUnicodeFractions(stripMarkdownFormatting(rawLine))
    .replace(/^\s*(?:[-•*▪‣–—]|☐|☑|\[\s?\])\s*/, '')
    .trim();
  if (!s || s.length > 110) return false;

  // Numbered cooking step ("1. Verwarm de oven...") is NOT an ingredient
  if (/^\d+\.\s+[A-ZÀ-Ý]/.test(s) && s.length > 35) return false;
  if (/^(?:stap|step)\s*\d+/i.test(s)) return false;

  // Long full sentence ending with a period with cooking verbs is a step, not an ingredient
  if (s.length > 68 && /\.\s*$/.test(s)) return false;
  if (
    /^(?:verwarm|bak|kook|snijd|snij|hak|meng|roer|voeg|zet|laat|breng|serveer|schenk|giet|schil|was|strooi|leg|doe|verhit|smelt|klop|rooster|stoof|blus|pureer|preheat|heat|chop|mix|stir|add|bake|cook|boil|serve)\b/i.test(
      s
    ) &&
    s.split(/\s+/).length >= 5
  ) {
    return false;
  }

  // Unwrap optional parens to inspect inside
  const { cleaned } = detectAndStripOptional(s);

  // Starts with quantity or fraction
  if (/^(?:ca\.?\s+|±\s*)?(?:\d+\/\d+|\d+(?:[.,]\d+)?)\s*/.test(cleaned)) {
    return true;
  }

  // Starts with bullet + short phrase
  if (/^\s*[-•*▪‣–—]\s+/.test(rawLine) && cleaned.length <= 75 && !/[.!?]\s+[A-Z]/.test(cleaned)) {
    return true;
  }

  // Starts with Dutch culinary unit or common staple ("peper en zout", "een snufje...", "olijfolie")
  if (
    /^(?:een\s+)?(?:snufje|snuifje|snuf|scheutje|scheut|handje|handvol|klontje|takje|blaadje|halve|peper|zout|olijfolie|boter|water|bloem|suiker|melk|room|peterselie|bieslook)\b/i.test(
      cleaned
    ) &&
    cleaned.length <= 65
  ) {
    return true;
  }

  return false;
}

// =============================================================================
// Steps parser
// =============================================================================

function splitGiantBlockIntoSteps(block: string): string[] {
  const sentences = block
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+(?=[A-ZÀ-Ý(])/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 2) return [block.trim()];

  const steps: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if (!current) {
      current = sentence;
    } else if (current.length + sentence.length < 210) {
      current = `${current} ${sentence}`;
    } else {
      steps.push(current);
      current = sentence;
    }
  }
  if (current) steps.push(current);
  return steps;
}

function parseStepsFromLines(rawLines: string[]): ParsedStep[] {
  const cleanedLines = rawLines.map((l) => stripMarkdownFormatting(l));

  // Check if explicit numbering ("1.", "1)", "Stap 1:") is used
  const numberedLineCount = cleanedLines.filter((l) =>
    /^(?:(?:stap|step)\s*\d+\s*[:.\-]?|\d+\s*[.)]\s+)/i.test(l)
  ).length;

  const rawSteps: string[] = [];

  if (numberedLineCount >= 2) {
    let current = '';
    for (const line of cleanedLines) {
      if (!line) {
        if (current) {
          rawSteps.push(current.trim());
          current = '';
        }
        continue;
      }
      const numMatch = line.match(/^(?:(?:stap|step)\s*\d+\s*[:.\-]?\s*|\d+\s*[.)]\s+)(.*)$/i);
      if (numMatch) {
        if (current) rawSteps.push(current.trim());
        current = numMatch[1].trim();
      } else if (current) {
        // Join continuation line cleanly; add period if previous line looks like a short subheading
        const needsPeriod = current.length <= 55 && !/[.!?:,;]$/.test(current);
        current = needsPeriod ? `${current}. ${line}` : `${current} ${line}`;
      } else {
        current = line;
      }
    }
    if (current) rawSteps.push(current.trim());
  } else {
    // Bullet or paragraph-based steps
    const hasBlankLineSeparators = cleanedLines.some((l) => l === '');
    const bulletLines = cleanedLines.filter((l) => /^[-•*▪‣–—]\s+/.test(l)).length;

    if (bulletLines >= 2) {
      for (const line of cleanedLines) {
        if (!line) continue;
        const stripped = line.replace(/^[-•*▪‣–—]\s+/, '').trim();
        if (stripped) rawSteps.push(stripped);
      }
    } else if (hasBlankLineSeparators) {
      let buf: string[] = [];
      for (const line of cleanedLines) {
        if (!line) {
          if (buf.length > 0) {
            rawSteps.push(buf.join(' ').trim());
            buf = [];
          }
        } else {
          // If previous buffered line was a short title-like heading without ending punctuation
          if (buf.length === 1 && buf[0].length <= 50 && !/[.!?:]$/.test(buf[0])) {
            buf[0] = `${buf[0]}.`;
          }
          buf.push(line);
        }
      }
      if (buf.length > 0) rawSteps.push(buf.join(' ').trim());
    } else {
      // Single newlines only: treat each non-empty line as a step, merging tiny heading lines
      const nonEmpty = cleanedLines.filter(Boolean);
      for (let i = 0; i < nonEmpty.length; i++) {
        const line = nonEmpty[i];
        if (line.length <= 42 && !/[.!?]$/.test(line) && i + 1 < nonEmpty.length) {
          rawSteps.push(`${line.replace(/:$/, '')}. ${nonEmpty[i + 1]}`);
          i++;
        } else {
          rawSteps.push(line);
        }
      }
    }
  }

  // If we ended up with one huge wall-of-text step (> 380 chars), break it into comfortable steps
  const expandedSteps: string[] = [];
  for (const step of rawSteps) {
    if (rawSteps.length === 1 && step.length > 380) {
      expandedSteps.push(...splitGiantBlockIntoSteps(step));
    } else {
      expandedSteps.push(step);
    }
  }

  return expandedSteps
    .map((stepText) => {
      const { cleaned, optional } = detectAndStripOptional(stepText);
      const finalText = capitalizeFirst(cleaned);
      return { text: finalText.slice(0, 1500), optional };
    })
    .filter((s) => s.text.length > 0)
    .slice(0, 40);
}

// =============================================================================
// Category inference from title & content
// =============================================================================

function inferRecipeCategory(title: string, fullText: string): RecipeCategory {
  const titleLower = title.toLowerCase();
  const combined = `${titleLower} ${fullText.slice(0, 600).toLowerCase()}`;

  if (/\b(?:soep|bouillon|velout[eé]|potage|bisque|minestrone|gazpacho|ramen|erwtensoep|tomatensoep|pompoensoep)\b/.test(titleLower)) {
    return 'Soep';
  }
  if (/\b(?:taart|cake|koekjes?|muffins?|brownies?|wafels?|pannenkoeken?|brood|brioche|scones?|biscuit|croissants?|speculoos|cheesecake|crumble|clafoutis|galette|quiche|gebak)\b/.test(titleLower)) {
    return 'Gebak';
  }
  if (/\b(?:dessert|nagerecht|toetje|mousse|tiramisu|pudding|panna\s+cotta|cr[eè]me\s+br[uû]l[eé]e|ijs|sorbet|sabayon|parfait|bavarois|rijstpap|chocolademousse|flan|profiteroles)\b/.test(titleLower)) {
    return 'Dessert';
  }
  if (/\b(?:ontbijt|brunch|granola|havermout|omelet|roerei|wentelteefjes|smoothie|shakshuka|french\s+toast|yoghurtbowl)\b/.test(titleLower)) {
    return 'Ontbijt & Brunch';
  }
  if (/\b(?:voorgerecht|hapje|amuse|carpaccio|tartaar|bruschetta|crostini|kroket|kroketten|aperitief|mezze|dip|tapenade|hummus)\b/.test(titleLower)) {
    return 'Voorgerecht';
  }
  if (
    /\b(?:bijgerecht|salade|puree|frietjes?|gratin|spruitjes|spruiten|rode\s+kool|witloof|witlof|coleslaw|chutney|compote|gegrilde\s+groenten|geroosterde\s+groenten|aardappel(?:tjes|salade|puree))\b/.test(
      titleLower
    ) &&
    !/\b(?:stoofvlees|lasagne|curry|pasta|risotto|kip|zalm|kabeljauw|biefstuk|varkens|gehakt|burger|pizza|stamppot|ovenschotel|paella)\b/.test(
      titleLower
    )
  ) {
    return 'Bijgerecht';
  }

  // Secondary check on body if title was poetic/ambiguous
  if (/\b(?:soep|bouillon)\b/.test(combined) && /\b(?:staafmixer|blender|bouillon)\b/.test(combined)) {
    return 'Soep';
  }

  return 'Hoofdgerecht';
}

// =============================================================================
// Main Parser Entry Point
// =============================================================================

export function parseRecipeText(
  rawText: string,
  ingredientMemory?: Record<string, StorageCategory>
): ParsedRecipeResult {
  const warnings: string[] = [];
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();

  if (!normalized) {
    return {
      title: '',
      subtitle: '',
      story: '',
      category: 'Hoofdgerecht',
      prepMinutes: null,
      cookMinutes: null,
      servings: null,
      authorName: '',
      ingredients: [],
      steps: [],
      notes: '',
      warnings: ['Plak eerst een recepttekst om om te zetten.'],
    };
  }

  const allLines = normalized.split('\n');

  let title = '';
  let explicitCategory: RecipeCategory | null = null;
  let servings: number | null = null;
  let prepMinutes: number | null = null;
  let cookMinutes: number | null = null;
  let totalMinutes: number | null = null;
  let authorName = '';

  const introLines: string[] = [];
  const storyLines: string[] = [];
  const ingredientLines: string[] = [];
  const stepLines: string[] = [];
  const noteLines: string[] = [];

  let currentSection: 'preamble' | SectionType = 'preamble';
  let foundExplicitIngredientsHeader = false;
  let foundExplicitStepsHeader = false;

  for (let i = 0; i < allLines.length; i++) {
    const rawLine = allLines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      if (currentSection === 'steps') stepLines.push('');
      else if (currentSection === 'story') storyLines.push('');
      else if (currentSection === 'notes') noteLines.push('');
      else if (currentSection === 'preamble' && introLines.length > 0) introLines.push('');
      continue;
    }

    const stripped = stripMarkdownFormatting(trimmed);

    // 1. Check section headers first
    const header = detectSectionHeader(stripped);
    if (header) {
      currentSection = header.section;
      if (header.section === 'ingredients') foundExplicitIngredientsHeader = true;
      if (header.section === 'steps') foundExplicitStepsHeader = true;

      // Also check if ingredients header contains "(4 personen)"
      if (header.section === 'ingredients') {
        const hdrMeta = extractMetadataFromLine(stripped);
        if (hdrMeta.servings !== null && servings === null) servings = hdrMeta.servings;
      }

      if (header.inlineRemainder) {
        if (header.section === 'ingredients') ingredientLines.push(header.inlineRemainder);
        else if (header.section === 'steps') stepLines.push(header.inlineRemainder);
        else if (header.section === 'story') storyLines.push(header.inlineRemainder);
        else if (header.section === 'notes') noteLines.push(header.inlineRemainder);
      }
      continue;
    }

    // 2. Preamble handling (title, category kicker, metadata, intro/story)
    if (currentSection === 'preamble') {
      // Check standalone category kicker before title (e.g. "HOOFDGERECHT")
      if (!title) {
        const catOnly = matchExplicitCategory(stripped);
        if (catOnly) {
          explicitCategory = catOnly;
          continue;
        }
      }

      // Check metadata line (servings, prep/cook time, author, category)
      const meta = extractMetadataFromLine(stripped);
      if (meta.servings !== null && servings === null) servings = meta.servings;
      if (meta.prepMinutes !== null && prepMinutes === null) prepMinutes = meta.prepMinutes;
      if (meta.cookMinutes !== null && cookMinutes === null) cookMinutes = meta.cookMinutes;
      if (meta.totalMinutes !== null && totalMinutes === null) totalMinutes = meta.totalMinutes;
      if (meta.authorName && !authorName) authorName = meta.authorName;
      if (meta.category && !explicitCategory) explicitCategory = meta.category;

      if (meta.consumedEntireLine) {
        continue;
      }

      // First substantive line becomes title
      if (!title) {
        title = stripped
          .replace(/^(?:recept|gerecht|titel)\s*[:\-]\s*/i, '')
          .replace(/^["„“'‘]+|["“”'’]+$/g, '')
          .trim();
        continue;
      }

      introLines.push(rawLine);
      continue;
    }

    // 3. Inside explicit sections
    if (currentSection === 'ingredients') {
      // Allow inline metadata like "Voor 4 personen" right under "Ingrediënten"
      const meta = extractMetadataFromLine(stripped);
      if (meta.consumedEntireLine) {
        if (meta.servings !== null && servings === null) servings = meta.servings;
        if (meta.prepMinutes !== null && prepMinutes === null) prepMinutes = meta.prepMinutes;
        if (meta.cookMinutes !== null && cookMinutes === null) cookMinutes = meta.cookMinutes;
        continue;
      }
      ingredientLines.push(rawLine);
    } else if (currentSection === 'steps') {
      stepLines.push(rawLine);
    } else if (currentSection === 'story') {
      storyLines.push(rawLine);
    } else if (currentSection === 'notes') {
      noteLines.push(rawLine);
    }
  }

  // 4. Smart fallback if text had NO explicit "Ingrediënten" or "Bereiding" headers
  if (!foundExplicitIngredientsHeader && !foundExplicitStepsHeader && introLines.length > 0) {
    const preIntro: string[] = [];
    const detectedIng: string[] = [];
    const detectedSteps: string[] = [];
    let phase: 'before_ing' | 'in_ing' | 'after_ing' = 'before_ing';

    for (let i = 0; i < introLines.length; i++) {
      const line = introLines[i];
      const trimmed = line.trim();
      if (!trimmed) {
        if (phase === 'after_ing') detectedSteps.push('');
        else if (phase === 'before_ing' && preIntro.length > 0) preIntro.push('');
        continue;
      }

      if (phase === 'before_ing') {
        const nextNonEmpty = introLines.slice(i + 1).find((l) => l.trim().length > 0) || '';
        if (
          looksLikeIngredientLine(line) ||
          isBareQuantityLine(line) ||
          (isIngredientSubheading(trimmed, true) && looksLikeIngredientLine(nextNonEmpty))
        ) {
          phase = 'in_ing';
          detectedIng.push(line);
        } else if (/^(?:(?:stap|step)\s*1\b|1\s*[.)]\s+)/i.test(stripMarkdownFormatting(trimmed))) {
          phase = 'after_ing';
          detectedSteps.push(line);
        } else {
          preIntro.push(line);
        }
      } else if (phase === 'in_ing') {
        if (isIngredientSubheading(trimmed, true)) {
          detectedIng.push(line);
          continue;
        }
        if (looksLikeIngredientLine(line) || isBareQuantityLine(line)) {
          detectedIng.push(line);
        } else {
          phase = 'after_ing';
          detectedSteps.push(line);
        }
      } else {
        detectedSteps.push(line);
      }
    }

    introLines.length = 0;
    introLines.push(...preIntro);
    ingredientLines.push(...detectedIng);
    stepLines.push(...detectedSteps);
  } else if (foundExplicitIngredientsHeader && !foundExplicitStepsHeader) {
    // Sometimes people write "Ingrediënten" followed by ingredients and then steps with NO "Bereiding" header
    const keptIng: string[] = [];
    let switchedToSteps = false;
    for (const line of ingredientLines) {
      const trimmed = line.trim();
      if (!trimmed) {
        if (switchedToSteps) stepLines.push('');
        continue;
      }
      if (!switchedToSteps) {
        const stripped = stripMarkdownFormatting(trimmed);
        const looksLikeNumberedStep = /^(?:(?:stap|step)\s*\d+|\d+\.\s+[A-ZÀ-Ý])/i.test(stripped) && stripped.length > 35;
        const looksLikeLongInstruction = stripped.length > 95 && !looksLikeIngredientLine(line);
        if (looksLikeNumberedStep || looksLikeLongInstruction) {
          switchedToSteps = true;
          stepLines.push(line);
        } else {
          keptIng.push(line);
        }
      } else {
        stepLines.push(line);
      }
    }
    ingredientLines.length = 0;
    ingredientLines.push(...keptIng);
  }

  // 5. Merge split bare quantity lines in ingredients (e.g. "500 g\nspruitjes")
  const mergedIngredientLines: string[] = [];
  for (let i = 0; i < ingredientLines.length; i++) {
    const curr = ingredientLines[i].trim();
    if (!curr) continue;
    if (
      isBareQuantityLine(curr) &&
      i + 1 < ingredientLines.length &&
      ingredientLines[i + 1].trim() &&
      !isIngredientSubheading(ingredientLines[i + 1], true)
    ) {
      mergedIngredientLines.push(`${curr} ${ingredientLines[i + 1].trim()}`);
      i++;
    } else {
      mergedIngredientLines.push(curr);
    }
  }

  const ingredients: Ingredient[] = [];
  mergedIngredientLines.forEach((line, idx) => {
    if (isIngredientSubheading(line, true)) {
      const headerTitle = cleanSubheadingTitle(line);
      if (headerTitle) {
        ingredients.push({
          id: `ing_hdr_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
          name: headerTitle,
          amount: '',
          unit: '',
          preparation: '',
          optional: false,
          isHeader: true,
          storageCategory: 'vers',
        });
      }
      return;
    }
    const parsed = parseIngredientLine(line, ingredientMemory, idx);
    if (parsed) ingredients.push(parsed);
  });

  // 6. Parse steps
  const steps = parseStepsFromLines(stepLines);

  // 7. Build subtitle & story from introLines + explicit storyLines
  const introParagraphs = introLines
    .join('\n')
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const explicitStoryText = storyLines
    .join('\n')
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n');

  let subtitle = '';
  let story = '';

  if (explicitStoryText) {
    story = explicitStoryText;
    if (introParagraphs.length > 0) {
      subtitle = introParagraphs[0].slice(0, 220);
    }
  } else if (introParagraphs.length === 1) {
    // Put a single intro/history block into `story` so it renders in italic as the dish's history
    story = introParagraphs[0];
  } else if (introParagraphs.length >= 2) {
    if (introParagraphs[0].length <= 140) {
      subtitle = introParagraphs[0];
      story = introParagraphs.slice(1).join('\n\n');
    } else {
      story = introParagraphs.join('\n\n');
    }
  }

  // 8. Reconcile totalMinutes if prep/cook weren't individually specified
  if (totalMinutes !== null && prepMinutes === null && cookMinutes === null) {
    const estPrep = Math.max(5, Math.round((totalMinutes * 0.3) / 5) * 5);
    prepMinutes = Math.min(estPrep, totalMinutes);
    cookMinutes = Math.max(0, totalMinutes - prepMinutes);
  }

  // 9. Notes
  const notes = noteLines
    .join('\n')
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 2000);

  // 10. Category
  const category = explicitCategory || inferRecipeCategory(title, normalized);

  if (!title) {
    warnings.push('Geen duidelijke titel herkend — vul de titel hieronder aan.');
  }
  if (ingredients.filter((i) => !i.isHeader).length === 0) {
    warnings.push('Geen ingrediëntenlijst herkend — zet eventueel het kopje "Ingrediënten" boven de lijst.');
  }
  if (steps.length === 0) {
    warnings.push('Geen bereidingsstappen herkend — zet eventueel het kopje "Bereiding" boven de stappen.');
  }

  return {
    title: title.slice(0, 140),
    subtitle: subtitle.slice(0, 220),
    story: story.slice(0, 3000),
    category,
    prepMinutes,
    cookMinutes,
    servings,
    authorName: authorName.slice(0, 100),
    ingredients: ingredients.slice(0, 60),
    steps,
    notes,
    warnings,
  };
}
