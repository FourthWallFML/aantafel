export type ProduceKind = 'groente' | 'fruit';
export type SeasonIntensity = 'top' | 'beperkt';

export interface SeasonalProduce {
  id: string;
  name: string;
  kind: ProduceKind;
  /** 1-indexed months (1 = jan ... 12 = dec) where produce is in peak local season in Belgium / West Europe */
  peakMonths: number[];
  /** 1-indexed months where produce is available from local cold storage or transition period */
  limitedMonths: number[];
  tip: string;
  recipeKeywords: string[];
}

export const DUTCH_MONTHS = [
  { num: 1, short: 'Jan', full: 'Januari', season: 'Winter' },
  { num: 2, short: 'Feb', full: 'Februari', season: 'Winter' },
  { num: 3, short: 'Mrt', full: 'Maart', season: 'Lente' },
  { num: 4, short: 'Apr', full: 'April', season: 'Lente' },
  { num: 5, short: 'Mei', full: 'Mei', season: 'Lente' },
  { num: 6, short: 'Jun', full: 'Juni', season: 'Zomer' },
  { num: 7, short: 'Jul', full: 'Juli', season: 'Zomer' },
  { num: 8, short: 'Aug', full: 'Augustus', season: 'Zomer' },
  { num: 9, short: 'Sep', full: 'September', season: 'Herfst' },
  { num: 10, short: 'Okt', full: 'Oktober', season: 'Herfst' },
  { num: 11, short: 'Nov', full: 'November', season: 'Herfst' },
  { num: 12, short: 'Dec', full: 'December', season: 'Winter' },
] as const;

export type SeasonId = 'lente' | 'zomer' | 'herfst' | 'winter';

export interface SeasonPeriod {
  id: SeasonId;
  label: string;
  inPhrase: string;
  months: [number, number, number];
  shortRange: string;
  monthsLabel: string;
}

export const SEASON_PERIODS: SeasonPeriod[] = [
  {
    id: 'lente',
    label: 'Lente',
    inPhrase: 'de lente',
    months: [3, 4, 5],
    shortRange: 'Mrt – Mei',
    monthsLabel: 'Maart · April · Mei',
  },
  {
    id: 'zomer',
    label: 'Zomer',
    inPhrase: 'de zomer',
    months: [6, 7, 8],
    shortRange: 'Jun – Aug',
    monthsLabel: 'Juni · Juli · Augustus',
  },
  {
    id: 'herfst',
    label: 'Herfst',
    inPhrase: 'de herfst',
    months: [9, 10, 11],
    shortRange: 'Sep – Nov',
    monthsLabel: 'September · Oktober · November',
  },
  {
    id: 'winter',
    label: 'Winter',
    inPhrase: 'de winter',
    months: [12, 1, 2],
    shortRange: 'Dec – Feb',
    monthsLabel: 'December · Januari · Februari',
  },
];

export function getSeasonForMonth(monthNum: number): SeasonId {
  const found = SEASON_PERIODS.find((s) => s.months.includes(monthNum));
  return found ? found.id : 'winter';
}

export type SeasonStrengthLevel = 0 | 1 | 2 | 3;

export interface MonthSeasonStrength {
  level: SeasonStrengthLevel;
  label: string;
  shortLabel: string;
}

/**
 * Bepaalt hoe sterk een groente of fruit in seizoen is voor een specifieke maand (1–12).
 * 3 = Hoogseizoen (midden in piekperiode of kort intensief piekseizoen)
 * 2 = Goed in seizoen (begin of einde van piekperiode)
 * 1 = Beperkt / bewaring (overgangs- of koelbewaarperiode)
 * 0 = Niet in seizoen in deze maand
 */
export function getMonthSeasonStrength(
  item: SeasonalProduce,
  monthNum: number
): MonthSeasonStrength {
  const prevMonth = monthNum === 1 ? 12 : monthNum - 1;
  const nextMonth = monthNum === 12 ? 1 : monthNum + 1;

  if (item.peakMonths.includes(monthNum)) {
    const isShortPeak = item.peakMonths.length <= 2;
    const isCorePeak =
      item.peakMonths.includes(prevMonth) && item.peakMonths.includes(nextMonth);

    if (isShortPeak || isCorePeak) {
      return {
        level: 3,
        label: 'Hoogseizoen',
        shortLabel: 'Hoogseizoen',
      };
    }

    return {
      level: 2,
      label: 'Goed in seizoen',
      shortLabel: 'Goed',
    };
  }

  if (item.limitedMonths.includes(monthNum)) {
    return {
      level: 1,
      label: 'Beperkt / bewaring',
      shortLabel: 'Beperkt',
    };
  }

  return {
    level: 0,
    label: 'Niet in seizoen',
    shortLabel: 'Niet nu',
  };
}

/**
 * Groenten- en fruitkalender voor België & West-Europa (gebaseerd op vollegrond & lokale bewaarteelt).
 */
export const BELGIAN_SEASONAL_PRODUCE: SeasonalProduce[] = [
  // GROENTEN
  {
    id: 'witloof',
    name: 'Witloof (grondwitloof)',
    kind: 'groente',
    peakMonths: [11, 12, 1, 2, 3],
    limitedMonths: [10, 4],
    tip: 'Belgisch kroonjuweel — gestoofd in boter, in de oven met ham of rauw met appel.',
    recipeKeywords: ['witloof', 'witlof'],
  },
  {
    id: 'spruitjes',
    name: 'Spruitjes',
    kind: 'groente',
    peakMonths: [10, 11, 12, 1, 2],
    limitedMonths: [3],
    tip: 'Na de eerste nachtvorst het zoetst; heerlijk geroosterd uit de oven met spek of hazelnoot.',
    recipeKeywords: ['spruit'],
  },
  {
    id: 'prei',
    name: 'Prei',
    kind: 'groente',
    peakMonths: [1, 2, 3, 4, 9, 10, 11, 12],
    limitedMonths: [5, 8],
    tip: 'Jaarrond betrouwbare West-Europese basis voor soepen, stoemp en stoofpotten.',
    recipeKeywords: ['prei'],
  },
  {
    id: 'pompoen',
    name: 'Pompoen (Hokkaido / Butternut)',
    kind: 'groente',
    peakMonths: [9, 10, 11, 12],
    limitedMonths: [1, 2],
    tip: 'Hokkaido hoef je niet te schillen — rooster eerst in de oven voor diepe smaak.',
    recipeKeywords: ['pompoen'],
  },
  {
    id: 'boerenkool',
    name: 'Boerenkool',
    kind: 'groente',
    peakMonths: [11, 12, 1, 2],
    limitedMonths: [10, 3],
    tip: 'Stevige winterkool boordevol vitamine C; kort roerbakken of in stamppot.',
    recipeKeywords: ['boerenkool'],
  },
  {
    id: 'savooikool',
    name: 'Savooikool',
    kind: 'groente',
    peakMonths: [10, 11, 12, 1, 2, 3],
    limitedMonths: [9],
    tip: 'Zacht gestoofd met room en mosterd of fijn gesneden in winterse stoemp.',
    recipeKeywords: ['savooi', 'kool'],
  },
  {
    id: 'rodekool',
    name: 'Rode kool',
    kind: 'groente',
    peakMonths: [9, 10, 11, 12, 1, 2],
    limitedMonths: [3, 4],
    tip: 'Klassiek met appel, kaneel en een scheutje appelazijn bij stoofvlees.',
    recipeKeywords: ['rode kool', 'rodekool'],
  },
  {
    id: 'knolselder',
    name: 'Knolselder',
    kind: 'groente',
    peakMonths: [10, 11, 12, 1, 2, 3],
    limitedMonths: [9],
    tip: 'Aromatisch in puree met aardappel, in soep of in schijven geroosterd.',
    recipeKeywords: ['knolselder', 'selder'],
  },
  {
    id: 'pastinaak',
    name: 'Pastinaak',
    kind: 'groente',
    peakMonths: [10, 11, 12, 1, 2, 3],
    limitedMonths: [],
    tip: 'Zoet-nootachtige vergeten groente; top uit de oven met tijm en honing.',
    recipeKeywords: ['pastinaak'],
  },
  {
    id: 'schorseneren',
    name: 'Schorseneren',
    kind: 'groente',
    peakMonths: [11, 12, 1, 2],
    limitedMonths: [10, 3],
    tip: 'De winterasperge — schillen onder stromend water met een scheutje citroensap.',
    recipeKeywords: ['schorsene'],
  },
  {
    id: 'veldsla',
    name: 'Veldsla',
    kind: 'groente',
    peakMonths: [10, 11, 12, 1, 2, 3],
    limitedMonths: [4, 9],
    tip: 'Tedere nootachtige wintersla, heerlijk bij warme geitenkaas of stoofgerechten.',
    recipeKeywords: ['veldsla', 'sla'],
  },
  {
    id: 'wortel',
    name: 'Wortelen',
    kind: 'groente',
    peakMonths: [6, 7, 8, 9, 10, 11, 12, 1, 2],
    limitedMonths: [3, 4, 5],
    tip: 'Zomerwortelen in bussel, in de winter stevige bewaarwortelen voor stoemp en soep.',
    recipeKeywords: ['wortel'],
  },
  {
    id: 'rode_biet',
    name: 'Rode biet',
    kind: 'groente',
    peakMonths: [8, 9, 10, 11, 12, 1, 2],
    limitedMonths: [3, 7],
    tip: 'Pof in aluminiumfolie in de oven voor een geconcentreerde aardse smaak.',
    recipeKeywords: ['rode biet', 'biet'],
  },
  {
    id: 'uien',
    name: 'Uien & sjalotten',
    kind: 'groente',
    peakMonths: [1, 2, 3, 4, 8, 9, 10, 11, 12],
    limitedMonths: [5, 6, 7],
    tip: 'Lokale bewaaruien zijn vrijwel het hele jaar beschikbaar vanuit België en Nederland.',
    recipeKeywords: ['ui', 'sjalot'],
  },
  {
    id: 'paddenstoelen',
    name: 'Bospaddenstoelen & champignons',
    kind: 'groente',
    peakMonths: [9, 10, 11],
    limitedMonths: [1, 2, 3, 4, 5, 6, 7, 8, 12],
    tip: 'In de herfst op hun best (cantharellen, eekhoorntjesbrood); gekweekte paddenstoelen hele jaar.',
    recipeKeywords: ['paddenstoel', 'champignon', 'cantharel', 'oesterzwam'],
  },
  {
    id: 'aardpeer',
    name: 'Aardpeer (topinamboer)',
    kind: 'groente',
    peakMonths: [11, 12, 1, 2],
    limitedMonths: [10, 3],
    tip: 'Zachte artisjoksmaak — heerlijk als romige wintersoep of flinterdunne chips.',
    recipeKeywords: ['aardpeer'],
  },
  {
    id: 'asperges',
    name: 'Witte & groene asperges',
    kind: 'groente',
    peakMonths: [4, 5, 6],
    limitedMonths: [],
    tip: 'Kort, kostbaar Belgisch seizoen van half april tot Sint-Jan (24 juni).',
    recipeKeywords: ['asperge'],
  },
  {
    id: 'rabarber',
    name: 'Rabarber',
    kind: 'groente',
    peakMonths: [4, 5, 6],
    limitedMonths: [7],
    tip: 'Officieel een groente; zalig als compote met aardbei of in crumble.',
    recipeKeywords: ['rabarber'],
  },
  {
    id: 'spinazie',
    name: 'Spinazie (vollegrond)',
    kind: 'groente',
    peakMonths: [4, 5, 6, 9, 10],
    limitedMonths: [3, 7, 8, 11],
    tip: 'Lentespinazie is mals voor salades; herfstspinazie ideaal om kort te laten slinken.',
    recipeKeywords: ['spinazie'],
  },
  {
    id: 'radijs',
    name: 'Radijsjes',
    kind: 'groente',
    peakMonths: [4, 5, 6, 7, 8, 9],
    limitedMonths: [3, 10],
    tip: 'Knapperig met enkel goede boter en grof zeezout op zuurdesembrood.',
    recipeKeywords: ['radijs'],
  },
  {
    id: 'bloemkool',
    name: 'Bloemkool',
    kind: 'groente',
    peakMonths: [6, 7, 8, 9, 10],
    limitedMonths: [5, 11],
    tip: 'Klassiek met witte kaassaus of in roosjes geroosterd met kerrie.',
    recipeKeywords: ['bloemkool'],
  },
  {
    id: 'broccoli',
    name: 'Broccoli',
    kind: 'groente',
    peakMonths: [6, 7, 8, 9, 10],
    limitedMonths: [5, 11],
    tip: 'Gebruik ook de geschilde stronk in schijfjes — even lekker als de roosjes.',
    recipeKeywords: ['broccoli'],
  },
  {
    id: 'courgette',
    name: 'Courgette',
    kind: 'groente',
    peakMonths: [7, 8, 9],
    limitedMonths: [6, 10],
    tip: 'Zomerovervloed uit de moestuin; top gegrild, in soep of pasta.',
    recipeKeywords: ['courgette'],
  },
  {
    id: 'tomaat',
    name: 'Tomaten (vollegrond & koude kas)',
    kind: 'groente',
    peakMonths: [7, 8, 9],
    limitedMonths: [6, 10],
    tip: 'Bewaar tomaten nooit in de koelkast zodat ze hun volle zomeraroma behouden.',
    recipeKeywords: ['tomaat', 'tomaten'],
  },
  {
    id: 'komkommer',
    name: 'Komkommer',
    kind: 'groente',
    peakMonths: [6, 7, 8, 9],
    limitedMonths: [5, 10],
    tip: 'Verfrissend in zomerse salades, tzatziki of ingelegd met dille en azijn.',
    recipeKeywords: ['komkommer'],
  },
  {
    id: 'sperziebonen',
    name: 'Prinsessenbonen (sperziebonen)',
    kind: 'groente',
    peakMonths: [7, 8, 9],
    limitedMonths: [6, 10],
    tip: 'Kort blancheren zodat ze heldergroen en beetgaar blijven.',
    recipeKeywords: ['boon', 'bonen', 'sperzie'],
  },
  {
    id: 'paprika',
    name: 'Paprika',
    kind: 'groente',
    peakMonths: [7, 8, 9],
    limitedMonths: [6, 10],
    tip: 'Zongeroosterd en gepeld ideaal voor sauzen en mediterrane stoofschotels.',
    recipeKeywords: ['paprika'],
  },
  {
    id: 'aubergine',
    name: 'Aubergine',
    kind: 'groente',
    peakMonths: [7, 8, 9],
    limitedMonths: [6, 10],
    tip: 'Zijdezacht wanneer je ze traag roostert met olijfolie en knoflook.',
    recipeKeywords: ['aubergine'],
  },
  {
    id: 'tuinerwten',
    name: 'Verse doperwten & peultjes',
    kind: 'groente',
    peakMonths: [6, 7],
    limitedMonths: [5, 8],
    tip: 'Vers gedopt in juni niet te vergelijken met blik; 2 minuten koken volstaat.',
    recipeKeywords: ['erwt', 'peultjes'],
  },

  // FRUIT
  {
    id: 'appels',
    name: 'Belgische appels (Jonagold, Elstar, Goudrenet)',
    kind: 'fruit',
    peakMonths: [9, 10, 11, 12, 1, 2, 3],
    limitedMonths: [4, 5, 8],
    tip: 'Goudrenetten zijn onklopbaar voor appeltaart en appelmoes; Jonagold uit de hand.',
    recipeKeywords: ['appel', 'goudrenet', 'elstar'],
  },
  {
    id: 'peren',
    name: 'Peren (Conference, Doyenné du Comice)',
    kind: 'fruit',
    peakMonths: [9, 10, 11, 12, 1, 2],
    limitedMonths: [3, 4, 8],
    tip: 'Conference-peren uit Haspengouw blijven maandenlang sappig in koelbewaring.',
    recipeKeywords: ['peer', 'peren'],
  },
  {
    id: 'aardbeien',
    name: 'Aardbeien (Hoogstraten / vollegrond)',
    kind: 'fruit',
    peakMonths: [5, 6, 7],
    limitedMonths: [4, 8, 9],
    tip: 'Spoel pas net voor het serveren en laat het kroontje zitten tegen wateropname.',
    recipeKeywords: ['aardbei'],
  },
  {
    id: 'kersen',
    name: 'Kersen (zoete & krieken)',
    kind: 'fruit',
    peakMonths: [6, 7],
    limitedMonths: [],
    tip: 'Hoogseizoen in Haspengouw — ook top om in te maken of voor clafoutis.',
    recipeKeywords: ['kers', 'kriek'],
  },
  {
    id: 'frambozen',
    name: 'Frambozen',
    kind: 'fruit',
    peakMonths: [6, 7, 8, 9],
    limitedMonths: [],
    tip: 'Teder zomerfruit; ideaal voor verse confituur of bij yoghurt.',
    recipeKeywords: ['framboos', 'frambozen'],
  },
  {
    id: 'blauwe_bessen',
    name: 'Blauwe bessen',
    kind: 'fruit',
    peakMonths: [7, 8],
    limitedMonths: [6, 9],
    tip: 'Heerlijk in pannenkoeken, havermout of zomerse muffins.',
    recipeKeywords: ['bosbes', 'blauwe bes'],
  },
  {
    id: 'pruimen',
    name: 'Pruimen & mirabellen',
    kind: 'fruit',
    peakMonths: [8, 9],
    limitedMonths: [7],
    tip: 'Zalig voor taart, compote of bij wild en gevogelte in de nazomer.',
    recipeKeywords: ['pruim', 'mirabel'],
  },
  {
    id: 'bramen',
    name: 'Bramen',
    kind: 'fruit',
    peakMonths: [8, 9],
    limitedMonths: [10],
    tip: 'Zoetzuur nazomerfruit; klassieke combinatie met appel in crumble.',
    recipeKeywords: ['braam', 'bramen'],
  },
  {
    id: 'druiven',
    name: 'Tafeldruiven (Overijse / kas)',
    kind: 'fruit',
    peakMonths: [8, 9, 10],
    limitedMonths: [],
    tip: 'Belgische serredruiven zijn een delicatesse bij een herfstige kaasplank.',
    recipeKeywords: ['druif', 'druiven'],
  },
  {
    id: 'kweeperen',
    name: 'Kweeperen',
    kind: 'fruit',
    peakMonths: [10, 11],
    limitedMonths: [],
    tip: 'Alleen gegaard eetbaar — verspreidt een onvergetelijke geur bij gelei of stoofpeer.',
    recipeKeywords: ['kweepeer'],
  },
  {
    id: 'walnoten_hazelnoten',
    name: 'Verse walnoten & hazelnoten',
    kind: 'fruit',
    peakMonths: [9, 10, 11],
    limitedMonths: [12, 1, 2],
    tip: 'Herfstoogst van eigen bodem; ideaal door salades, gebak en herfstpasta.',
    recipeKeywords: ['walnoot', 'walnoten', 'hazelnoot'],
  },
];
