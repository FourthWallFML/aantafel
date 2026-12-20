import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Minus,
  Moon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sun,
  Timer,
  X,
} from 'lucide-react';
import { Ingredient } from '../types';
import {
  extractStepDurations,
  formatCountdown,
  formatDurationBadge,
  playTimerChime,
} from '../utils/cookingTimers';
import { scaleAmountString } from '../utils/ingredientCategorizer';
import {
  formatIngredientParts,
  isStepOptional,
  splitFirstSentence,
} from '../utils/recipeFormatting';

export interface CookableRecipe {
  id: string;
  title: string;
  subtitle?: string;
  category: string;
  servings: number;
  prepMinutes: number;
  cookMinutes: number;
  ingredients: Ingredient[];
  steps: string[];
  optionalStepIndices?: number[];
  notes?: string;
}

interface CookModeModalProps {
  /** Een of meerdere recepten om samen te koken (swipebaar bij 2+ gerechten) */
  recipes: CookableRecipe[];
  /** Optionele startporties per recept-ID */
  initialServingsById?: Record<string, number>;
  /** Optionele volledige receptenlijst om tijdens het koken extra gerechten bij te voegen */
  availableRecipes?: CookableRecipe[];
  onClose: () => void;
}

interface ActiveKitchenTimer {
  id: string;
  label: string;
  totalSeconds: number;
  remainingSeconds: number;
  running: boolean;
  finished: boolean;
}

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
}

function formatShortDuration(minutes: number): string {
  if (!minutes || minutes <= 0) return '';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} uur` : `${h} u ${m} min`;
}

export function CookModeModal({
  recipes,
  initialServingsById,
  availableRecipes = [],
  onClose,
}: CookModeModalProps) {
  const [sessionRecipes, setSessionRecipes] = useState<CookableRecipe[]>(() =>
    recipes.length > 0 ? recipes : []
  );
  const [activeDishIndex, setActiveDishIndex] = useState(0);

  // Per-dish independent cooking state
  const [servingsById, setServingsById] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const r of recipes) {
      map[r.id] = initialServingsById?.[r.id] || r.servings || 4;
    }
    return map;
  });
  const [checkedIngredientsById, setCheckedIngredientsById] = useState<Record<string, string[]>>({});
  const [checkedStepsById, setCheckedStepsById] = useState<Record<string, number[]>>({});

  // UI toggles
  const [darkKitchen, setDarkKitchen] = useState(false);
  const [mobileIngredientsExpanded, setMobileIngredientsExpanded] = useState(true);
  const [addDishPickerOpen, setAddDishPickerOpen] = useState(false);
  const [dishSearch, setDishSearch] = useState('');

  // Wake Lock state
  const wakeLockSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  const [keepAwakeWanted, setKeepAwakeWanted] = useState(true);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  // Multi-timer state (shared across all dishes in the cooking session)
  const [timers, setTimers] = useState<ActiveKitchenTimer[]>([]);
  const [timerCreatorOpen, setTimerCreatorOpen] = useState(false);
  const [newTimerLabel, setNewTimerLabel] = useState('');
  const [newTimerMinutes, setNewTimerMinutes] = useState('10');
  const [newTimerSeconds, setNewTimerSeconds] = useState('0');

  // Touch swipe tracking for switching between dishes
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const safeDishIndex = Math.min(activeDishIndex, Math.max(0, sessionRecipes.length - 1));
  const activeRecipe = sessionRecipes[safeDishIndex];
  const hasMultipleDishes = sessionRecipes.length > 1;

  const activeSteps = useMemo(
    () => (activeRecipe ? activeRecipe.steps.filter((s) => s.trim().length > 0) : []),
    [activeRecipe]
  );

  const activeServings = activeRecipe
    ? servingsById[activeRecipe.id] || activeRecipe.servings || 4
    : 4;
  const activeRatio =
    activeRecipe && activeRecipe.servings > 0 ? activeServings / activeRecipe.servings : 1;

  const activeCheckedIngSet = useMemo(
    () => new Set(activeRecipe ? checkedIngredientsById[activeRecipe.id] || [] : []),
    [activeRecipe, checkedIngredientsById]
  );
  const activeCheckedStepSet = useMemo(
    () => new Set(activeRecipe ? checkedStepsById[activeRecipe.id] || [] : []),
    [activeRecipe, checkedStepsById]
  );

  const activeIngredientCount = useMemo(
    () => (activeRecipe ? activeRecipe.ingredients.filter((i) => !i.isHeader).length : 0),
    [activeRecipe]
  );

  const addableRecipes = useMemo(() => {
    const inSession = new Set(sessionRecipes.map((r) => r.id));
    const q = dishSearch.trim().toLowerCase();
    return availableRecipes.filter((r) => {
      if (inSession.has(r.id)) return false;
      if (!q) return true;
      return r.title.toLowerCase().includes(q) || r.category.toLowerCase().includes(q);
    });
  }, [availableRecipes, sessionRecipes, dishSearch]);

  // Request & manage Screen Wake Lock
  useEffect(() => {
    if (!wakeLockSupported || !keepAwakeWanted) {
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
      return;
    }

    let cancelled = false;

    const acquire = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
        };
        if (!nav.wakeLock) return;
        const sentinel = await nav.wakeLock.request('screen');
        if (cancelled) {
          void sentinel.release().catch(() => {});
          return;
        }
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
      } catch {
        if (!cancelled) setWakeLockActive(false);
      }
    };

    void acquire();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && keepAwakeWanted && !cancelled) {
        void acquire();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
    };
  }, [wakeLockSupported, keepAwakeWanted]);

  // Lock body scroll while full-screen Cook Mode is open
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Tick all active kitchen timers every second
  useEffect(() => {
    const hasRunning = timers.some((t) => t.running && !t.finished);
    if (!hasRunning) return;

    const interval = window.setInterval(() => {
      let newlyFinished = false;
      setTimers((prev) =>
        prev.map((timer) => {
          if (!timer.running || timer.finished) return timer;
          if (timer.remainingSeconds <= 1) {
            newlyFinished = true;
            return { ...timer, remainingSeconds: 0, running: false, finished: true };
          }
          return { ...timer, remainingSeconds: timer.remainingSeconds - 1 };
        })
      );
      if (newlyFinished) {
        playTimerChime();
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [timers]);

  const switchDish = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(sessionRecipes.length - 1, nextIndex));
      setActiveDishIndex(clamped);
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [sessionRecipes.length]
  );

  // Keyboard navigation: Escape closes modal/picker; Left/Right switches dishes when multiple
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        if (addDishPickerOpen) {
          setAddDishPickerOpen(false);
        } else {
          onClose();
        }
      } else if (hasMultipleDishes && e.key === 'ArrowRight') {
        e.preventDefault();
        switchDish((safeDishIndex + 1) % sessionRecipes.length);
      } else if (hasMultipleDishes && e.key === 'ArrowLeft') {
        e.preventDefault();
        switchDish((safeDishIndex - 1 + sessionRecipes.length) % sessionRecipes.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    addDishPickerOpen,
    hasMultipleDishes,
    onClose,
    safeDishIndex,
    sessionRecipes.length,
    switchDish,
  ]);

  // Touch swipe handlers for multi-dish switching
  const handleTouchStart = (e: React.TouchEvent) => {
    if (!hasMultipleDishes || e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
    setSwipeOffsetX(0);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!hasMultipleDishes || !touchStartRef.current || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;

    // Only engage visual horizontal drag if clearly a horizontal gesture
    if (Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      const atStart = safeDishIndex === 0 && dx > 0;
      const atEnd = safeDishIndex === sessionRecipes.length - 1 && dx < 0;
      const damped = atStart || atEnd ? dx * 0.22 : dx * 0.45;
      setSwipeOffsetX(Math.max(-90, Math.min(90, damped)));
    } else if (Math.abs(dy) > Math.abs(dx)) {
      setSwipeOffsetX(0);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!hasMultipleDishes || !touchStartRef.current) {
      setSwipeOffsetX(0);
      return;
    }
    const start = touchStartRef.current;
    touchStartRef.current = null;
    setSwipeOffsetX(0);

    const endTouch = e.changedTouches[0];
    if (!endTouch) return;
    const dx = endTouch.clientX - start.x;
    const dy = endTouch.clientY - start.y;

    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.35) {
      if (dx < 0 && safeDishIndex < sessionRecipes.length - 1) {
        switchDish(safeDishIndex + 1);
      } else if (dx > 0 && safeDishIndex > 0) {
        switchDish(safeDishIndex - 1);
      }
    }
  };

  // Timer actions
  const startTimer = (seconds: number, label?: string) => {
    const cleanSecs = Math.max(5, Math.round(seconds));
    const defaultLabel =
      label?.trim() ||
      (hasMultipleDishes && activeRecipe
        ? `${activeRecipe.title.slice(0, 22)} · ${formatDurationBadge(cleanSecs)}`
        : `Wekker ${timers.length + 1} · ${formatDurationBadge(cleanSecs)}`);

    setTimers((prev) => [
      ...prev,
      {
        id: `kt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        label: defaultLabel,
        totalSeconds: cleanSecs,
        remainingSeconds: cleanSecs,
        running: true,
        finished: false,
      },
    ]);
  };

  const handleCreateCustomTimer = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Math.max(0, Number.parseInt(newTimerMinutes || '0', 10) || 0);
    const secs = Math.max(0, Number.parseInt(newTimerSeconds || '0', 10) || 0);
    const total = mins * 60 + secs;
    if (total <= 0) return;

    startTimer(total, newTimerLabel.trim() || undefined);
    setNewTimerLabel('');
    setTimerCreatorOpen(false);
  };

  const toggleTimerRunning = (id: string) => {
    setTimers((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        if (t.finished) {
          return { ...t, remainingSeconds: t.totalSeconds, running: true, finished: false };
        }
        return { ...t, running: !t.running };
      })
    );
  };

  const adjustTimerSeconds = (id: string, delta: number) => {
    setTimers((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        const nextRem = Math.max(10, t.remainingSeconds + delta);
        return {
          ...t,
          remainingSeconds: nextRem,
          totalSeconds: Math.max(t.totalSeconds, nextRem),
          finished: false,
        };
      })
    );
  };

  const resetTimer = (id: string) => {
    setTimers((prev) =>
      prev.map((t) =>
        t.id === id
          ? { ...t, remainingSeconds: t.totalSeconds, running: false, finished: false }
          : t
      )
    );
  };

  const removeTimer = (id: string) => {
    setTimers((prev) => prev.filter((t) => t.id !== id));
  };

  // Dish session mutations
  const handleAddDishToSession = (dish: CookableRecipe) => {
    setSessionRecipes((prev) => {
      if (prev.some((r) => r.id === dish.id)) return prev;
      const next = [...prev, dish];
      setActiveDishIndex(next.length - 1);
      return next;
    });
    setServingsById((prev) => ({
      ...prev,
      [dish.id]: prev[dish.id] || dish.servings || 4,
    }));
    setAddDishPickerOpen(false);
    setDishSearch('');
  };

  const handleRemoveDishFromSession = (dishId: string) => {
    if (sessionRecipes.length <= 1) return;
    setSessionRecipes((prev) => {
      const idx = prev.findIndex((r) => r.id === dishId);
      const next = prev.filter((r) => r.id !== dishId);
      if (idx !== -1 && safeDishIndex >= next.length) {
        setActiveDishIndex(Math.max(0, next.length - 1));
      }
      return next;
    });
  };

  const toggleIngredient = (ingId: string) => {
    if (!activeRecipe) return;
    setCheckedIngredientsById((prev) => {
      const list = prev[activeRecipe.id] || [];
      const next = list.includes(ingId)
        ? list.filter((x) => x !== ingId)
        : [...list, ingId];
      return { ...prev, [activeRecipe.id]: next };
    });
  };

  const toggleStep = (stepIdx: number) => {
    if (!activeRecipe) return;
    setCheckedStepsById((prev) => {
      const list = prev[activeRecipe.id] || [];
      const next = list.includes(stepIdx)
        ? list.filter((x) => x !== stepIdx)
        : [...list, stepIdx];
      return { ...prev, [activeRecipe.id]: next };
    });
  };

  const updateServings = (delta: number) => {
    if (!activeRecipe) return;
    setServingsById((prev) => {
      const current = prev[activeRecipe.id] || activeRecipe.servings || 4;
      return { ...prev, [activeRecipe.id]: Math.max(1, Math.min(100, current + delta)) };
    });
  };

  if (!activeRecipe) return null;

  // Complete light / dark kitchen theme token pairs
  const shellBg = darkKitchen ? 'bg-[#111312] text-[#F4F4F1]' : 'bg-[#FAFAFA] text-[#111315]';
  const surfaceBg = darkKitchen
    ? 'bg-[#181B19] border-[#2A2F2C]'
    : 'bg-white border-zinc-200';
  const subtleBg = darkKitchen
    ? 'bg-[#222724] text-[#E2E6E3]'
    : 'bg-zinc-100 text-zinc-800';
  const mutedText = darkKitchen ? 'text-zinc-400' : 'text-zinc-500';
  const borderCol = darkKitchen ? 'border-[#2A2F2C]' : 'border-zinc-200';
  const accentText = darkKitchen ? 'text-emerald-400' : 'text-[#14532D]';

  const canAddMoreDishes = availableRecipes.some(
    (r) => !sessionRecipes.some((s) => s.id === r.id)
  );

  return (
    <div
      className={`fixed inset-0 z-[60] flex flex-col ${shellBg} transition-colors duration-200`}
      role="dialog"
      aria-modal="true"
      aria-label={`Kookmodus: ${activeRecipe.title}`}
    >
      {/* Top Bar */}
      <header className={`border-b ${borderCol} ${surfaceBg} shrink-0`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-2.5">
            <span
              className={`text-xs font-semibold uppercase tracking-[0.12em] shrink-0 hidden sm:inline ${accentText}`}
            >
              Kookmodus
            </span>
            <span aria-hidden="true" className={`hidden sm:inline ${mutedText}`}>
              ·
            </span>
            <h1 className="font-editorial text-lg sm:text-xl font-semibold truncate">
              {activeRecipe.title}
            </h1>
            {hasMultipleDishes && (
              <span className={`text-xs font-mono tabular-nums shrink-0 ${mutedText}`}>
                ({safeDishIndex + 1}/{sessionRecipes.length})
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Add another dish to cook alongside */}
            {canAddMoreDishes && (
              <button
                type="button"
                onClick={() => setAddDishPickerOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 text-xs font-medium rounded-lg border ${borderCol} transition-colors whitespace-nowrap cursor-pointer ${
                  addDishPickerOpen
                    ? 'bg-[#14532D] border-[#14532D] text-white'
                    : darkKitchen
                      ? 'bg-[#222724] hover:bg-[#2A302C]'
                      : 'bg-white hover:bg-zinc-100'
                }`}
                title="Voeg een extra recept toe om samen te koken en tussen te swipen"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Gerecht erbij</span>
                <span className="sm:hidden">Gerecht</span>
              </button>
            )}

            {/* Wake Lock toggle */}
            {wakeLockSupported && (
              <button
                type="button"
                onClick={() => setKeepAwakeWanted((w) => !w)}
                title={
                  keepAwakeWanted
                    ? 'Scherm blijft aan tijdens het koken'
                    : 'Scherm mag in slaapstand'
                }
                className={`hidden md:inline-flex items-center gap-1.5 min-h-[40px] px-3 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                  keepAwakeWanted && wakeLockActive
                    ? darkKitchen
                      ? 'bg-emerald-950/70 border-emerald-800 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-200 text-[#14532D]'
                    : `${borderCol} ${mutedText}`
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>{keepAwakeWanted ? 'Scherm blijft aan' : 'Scherm normaal'}</span>
              </button>
            )}

            {/* Dark/Light kitchen toggle */}
            <button
              type="button"
              onClick={() => setDarkKitchen((d) => !d)}
              title={darkKitchen ? 'Lichte weergave' : 'Donkere keukenweergave'}
              aria-label={darkKitchen ? 'Lichte weergave' : 'Donkere keukenweergave'}
              className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer ${subtleBg}`}
            >
              {darkKitchen ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Close */}
            <button
              type="button"
              onClick={onClose}
              className={`min-h-[40px] px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border ${borderCol} transition-colors whitespace-nowrap cursor-pointer hover:opacity-80`}
              aria-label="Kookmodus sluiten"
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">Sluiten</span>
            </button>
          </div>
        </div>

        {/* Multi-Dish Swipe & Switcher Bar (when 2+ recipes are open together) */}
        {hasMultipleDishes && (
          <div className={`border-t ${borderCol} px-4 sm:px-6 py-2`}>
            <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => switchDish(safeDishIndex - 1)}
                disabled={safeDishIndex === 0}
                className={`min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg border ${borderCol} disabled:opacity-30 cursor-pointer shrink-0`}
                aria-label="Vorig gerecht"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 flex-1">
                {sessionRecipes.map((dish, idx) => {
                  const isActive = idx === safeDishIndex;
                  return (
                    <div
                      key={dish.id}
                      className={`inline-flex items-center rounded-lg border transition-colors shrink-0 ${
                        isActive
                          ? 'bg-[#14532D] border-[#14532D] text-white'
                          : `${borderCol} ${
                              darkKitchen
                                ? 'bg-[#222724] text-zinc-200 hover:bg-[#2A302C]'
                                : 'bg-zinc-50 text-zinc-700 hover:bg-zinc-100'
                            }`
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => switchDish(idx)}
                        className="px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer flex items-center gap-1.5"
                      >
                        <span className="font-mono text-[11px] opacity-75">{idx + 1}.</span>
                        <span className="max-w-[180px] truncate">{dish.title}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveDishFromSession(dish.id)}
                        className={`pr-2 pl-0.5 py-1.5 opacity-70 hover:opacity-100 cursor-pointer`}
                        title={`${dish.title} uit deze kooksessie halen`}
                        aria-label={`${dish.title} verwijderen uit kooksessie`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className={`hidden md:inline text-[11px] whitespace-nowrap ${mutedText}`}>
                  Swipe of gebruik ← →
                </span>
                <button
                  type="button"
                  onClick={() => switchDish(safeDishIndex + 1)}
                  disabled={safeDishIndex === sessionRecipes.length - 1}
                  className={`min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg border ${borderCol} disabled:opacity-30 cursor-pointer`}
                  aria-label="Volgend gerecht"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Main Full-Screen Single-View Recipe Canvas (Swipeable horizontally when 2+ dishes) */}
      <div
        ref={scrollContainerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="flex-1 min-h-0 overflow-y-auto"
      >
        <div
          className="max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-8 transition-transform duration-150"
          style={
            swipeOffsetX !== 0 ? { transform: `translateX(${swipeOffsetX}px)` } : undefined
          }
        >
          {/* Recipe Header Strip */}
          <div className={`pb-5 mb-6 border-b ${borderCol} flex flex-wrap items-end justify-between gap-4`}>
            <div className="space-y-1.5 min-w-0">
              <div className={`flex flex-wrap items-center gap-2 text-xs ${mutedText}`}>
                <span className={`font-semibold uppercase tracking-[0.12em] ${accentText}`}>
                  {activeRecipe.category}
                </span>
                {activeRecipe.prepMinutes > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Voorbereiden: {formatShortDuration(activeRecipe.prepMinutes)}</span>
                  </>
                )}
                {activeRecipe.cookMinutes > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Bereiden: {formatShortDuration(activeRecipe.cookMinutes)}</span>
                  </>
                )}
              </div>
              <h2 className="font-editorial text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight leading-tight">
                {activeRecipe.title}
              </h2>
              {activeRecipe.subtitle && (
                <p className={`text-sm italic max-w-2xl ${mutedText}`}>
                  {activeRecipe.subtitle}
                </p>
              )}
            </div>

            {/* Servings Scaler */}
            <div className="flex items-center gap-2 shrink-0">
              <span className={`text-xs font-medium ${mutedText}`}>Porties:</span>
              <div className={`inline-flex items-center gap-1 p-0.5 rounded-lg ${subtleBg}`}>
                <button
                  type="button"
                  onClick={() => updateServings(-1)}
                  className="w-9 h-9 flex items-center justify-center rounded-md hover:bg-black/10 transition-colors cursor-pointer"
                  aria-label="Minder personen"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 text-sm font-semibold tabular-nums whitespace-nowrap">
                  {activeServings} pers.
                </span>
                <button
                  type="button"
                  onClick={() => updateServings(1)}
                  className="w-9 h-9 flex items-center justify-center rounded-md hover:bg-black/10 transition-colors cursor-pointer"
                  aria-label="Meer personen"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Full Recipe At Once: Ingredients Left + All Steps Right */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            {/* Left Column: Complete Checkable Ingredients */}
            <section className="lg:col-span-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setMobileIngredientsExpanded((v) => !v)}
                  className="lg:pointer-events-none flex items-center gap-2 text-left cursor-pointer lg:cursor-default"
                >
                  <h3 className="text-sm font-bold uppercase tracking-[0.1em]">
                    Ingrediënten ({activeCheckedIngSet.size}/{activeIngredientCount})
                  </h3>
                  <span className={`lg:hidden ${mutedText}`}>
                    {mobileIngredientsExpanded ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </span>
                </button>

                {activeCheckedIngSet.size > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setCheckedIngredientsById((prev) => ({ ...prev, [activeRecipe.id]: [] }))
                    }
                    className={`text-xs underline underline-offset-2 ${mutedText} hover:opacity-80 cursor-pointer`}
                  >
                    Reset
                  </button>
                )}
              </div>

              <div className={`${mobileIngredientsExpanded ? 'block' : 'hidden lg:block'}`}>
                <ul className="space-y-1">
                  {activeRecipe.ingredients.map((ing, idx) => {
                    if (ing.isHeader) {
                      return (
                        <li
                          key={ing.id}
                          className={`${
                            idx > 0 ? 'pt-4' : 'pt-1'
                          } pb-1 border-b ${borderCol} text-[11px] font-bold uppercase tracking-[0.1em] ${accentText}`}
                        >
                          {ing.name}
                        </li>
                      );
                    }

                    const scaled = scaleAmountString(ing.amount, activeRatio);
                    const { boldPart, prepPart, optional } = formatIngredientParts(ing, scaled);
                    const checked = activeCheckedIngSet.has(ing.id);

                    return (
                      <li key={ing.id}>
                        <button
                          type="button"
                          onClick={() => toggleIngredient(ing.id)}
                          className={`w-full min-h-[40px] px-2.5 py-1.5 rounded-lg text-left flex items-start gap-2.5 transition-colors cursor-pointer ${
                            checked
                              ? darkKitchen
                                ? 'bg-[#1D221F] opacity-45'
                                : 'bg-zinc-100 opacity-45'
                              : darkKitchen
                                ? 'hover:bg-[#1D221F]'
                                : 'hover:bg-zinc-100/80'
                          }`}
                        >
                          <span
                            className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                              checked
                                ? 'bg-[#14532D] border-[#14532D] text-white'
                                : darkKitchen
                                  ? 'border-zinc-600'
                                  : 'border-zinc-300 bg-white'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                          <span className={`text-[15px] leading-snug ${checked ? 'line-through' : ''}`}>
                            {optional && <span className={mutedText}>(</span>}
                            <strong className="font-semibold">{boldPart}</strong>
                            {prepPart && <span className={mutedText}> {prepPart}</span>}
                            {optional && <span className={mutedText}>)</span>}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </section>

            {/* Right Column: ALL Preparation Steps Visible Together */}
            <section className="lg:col-span-8 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold uppercase tracking-[0.1em]">
                  Bereiding ({activeSteps.length} stappen)
                </h3>
                {activeCheckedStepSet.size > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setCheckedStepsById((prev) => ({ ...prev, [activeRecipe.id]: [] }))
                    }
                    className={`text-xs underline underline-offset-2 ${mutedText} hover:opacity-80 cursor-pointer`}
                  >
                    Stappen resetten
                  </button>
                )}
              </div>

              {activeSteps.length === 0 ? (
                <p className={`text-base ${mutedText}`}>
                  Dit recept bevat nog geen bereidingsstappen.
                </p>
              ) : (
                <ol className="space-y-4">
                  {activeSteps.map((step, index) => {
                    const { firstSentence, rest } = splitFirstSentence(step);
                    const optional = isStepOptional(activeRecipe.optionalStepIndices, index);
                    const done = activeCheckedStepSet.has(index);
                    const durations = extractStepDurations(step);

                    return (
                      <li
                        key={index}
                        className={`rounded-xl p-3.5 sm:p-4 border transition-colors ${
                          done
                            ? darkKitchen
                              ? 'bg-[#161917] border-[#222724] opacity-50'
                              : 'bg-zinc-50 border-zinc-200/70 opacity-50'
                            : surfaceBg
                        }`}
                      >
                        <div className="flex items-start gap-3.5">
                          <button
                            type="button"
                            onClick={() => toggleStep(index)}
                            title={done ? 'Markeer als nog te doen' : 'Vink stap af'}
                            aria-label={`Stap ${index + 1} ${done ? 'afgevinkt' : 'afvinken'}`}
                            className={`mt-0.5 w-8 h-8 rounded-lg text-xs font-bold tabular-nums inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                              done
                                ? 'bg-[#14532D] text-white'
                                : subtleBg
                            }`}
                          >
                            {done ? <Check className="w-4 h-4" /> : index + 1}
                          </button>

                          <div className="min-w-0 flex-1 space-y-2.5">
                            <p
                              onClick={() => toggleStep(index)}
                              className={`text-base sm:text-lg lg:text-[19px] leading-[1.6] cursor-pointer ${
                                done ? 'line-through' : ''
                              }`}
                            >
                              {optional && <span className={mutedText}>(</span>}
                              <strong className="font-bold">{firstSentence}</strong>
                              {rest && <span className="font-normal"> {rest}</span>}
                              {optional && <span className={mutedText}>)</span>}
                            </p>

                            {durations.length > 0 && (
                              <div className="flex flex-wrap items-center gap-2">
                                {durations.map((dur) => (
                                  <button
                                    key={dur.id}
                                    type="button"
                                    onClick={() =>
                                      startTimer(
                                        dur.seconds,
                                        hasMultipleDishes
                                          ? `${activeRecipe.title.slice(0, 18)} · Stap ${index + 1}`
                                          : `Stap ${index + 1} · ${dur.label}`
                                      )
                                    }
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                                      darkKitchen
                                        ? 'bg-emerald-950/60 border-emerald-800 text-emerald-300 hover:bg-[#14532D] hover:text-white'
                                        : 'bg-emerald-50 border-emerald-200 text-[#14532D] hover:bg-[#14532D] hover:text-white'
                                    }`}
                                  >
                                    <Timer className="w-3.5 h-3.5" />
                                    <span>Zet wekker · {dur.label}</span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}

              {/* Notes / Kooktip */}
              {activeRecipe.notes && (
                <div className={`pt-4 border-t ${borderCol}`}>
                  <p className={`text-xs font-semibold uppercase tracking-[0.1em] mb-1 ${mutedText}`}>
                    Kooktip
                  </p>
                  <p className={`text-sm sm:text-base italic leading-relaxed whitespace-pre-line ${mutedText}`}>
                    {activeRecipe.notes}
                  </p>
                </div>
              )}
            </section>
          </div>
        </div>
      </div>

      {/* Compact Persistent Multi-Timer Kitchen Bar */}
      <footer
        aria-label="Kookwekkers"
        className={`border-t ${borderCol} ${surfaceBg} px-4 sm:px-6 py-2.5 shrink-0`}
      >
        <div className="max-w-7xl mx-auto space-y-2.5">
          {/* Inline New Timer Creator (opened via + Wekker) */}
          {timerCreatorOpen && (
            <form
              onSubmit={handleCreateCustomTimer}
              className={`p-3 rounded-xl border ${borderCol} ${
                darkKitchen ? 'bg-[#121514]' : 'bg-zinc-50'
              } flex flex-wrap items-center gap-2`}
            >
              <input
                type="text"
                value={newTimerLabel}
                onChange={(e) => setNewTimerLabel(e.target.value)}
                placeholder="Label (bv. Aardappelen, Oven...)"
                maxLength={40}
                className={`flex-1 min-w-[150px] min-h-[38px] px-3 text-xs rounded-lg border ${borderCol} ${
                  darkKitchen ? 'bg-[#181B19] text-white' : 'bg-white text-zinc-950'
                }`}
              />

              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={0}
                  max={600}
                  value={newTimerMinutes}
                  onChange={(e) => setNewTimerMinutes(e.target.value)}
                  aria-label="Minuten"
                  className={`w-16 min-h-[38px] px-2 text-xs font-mono tabular-nums rounded-lg border ${borderCol} ${
                    darkKitchen ? 'bg-[#181B19] text-white' : 'bg-white text-zinc-950'
                  }`}
                />
                <span className={`text-xs ${mutedText}`}>min</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={newTimerSeconds}
                  onChange={(e) => setNewTimerSeconds(e.target.value)}
                  aria-label="Seconden"
                  className={`w-14 min-h-[38px] px-2 text-xs font-mono tabular-nums rounded-lg border ${borderCol} ${
                    darkKitchen ? 'bg-[#181B19] text-white' : 'bg-white text-zinc-950'
                  }`}
                />
                <span className={`text-xs ${mutedText}`}>sec</span>
              </div>

              <div className="flex items-center gap-1">
                {[3, 5, 10, 15, 20].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      startTimer(m * 60, newTimerLabel.trim() || undefined);
                      setNewTimerLabel('');
                      setTimerCreatorOpen(false);
                    }}
                    className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold tabular-nums cursor-pointer ${subtleBg} hover:opacity-80`}
                  >
                    {m}m
                  </button>
                ))}
              </div>

              <button
                type="submit"
                className="min-h-[38px] px-3.5 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-lg whitespace-nowrap cursor-pointer"
              >
                Start wekker
              </button>
              <button
                type="button"
                onClick={() => setTimerCreatorOpen(false)}
                className={`min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg ${mutedText} hover:opacity-80 cursor-pointer`}
                aria-label="Wekker-invoer sluiten"
              >
                <X className="w-4 h-4" />
              </button>
            </form>
          )}

          {/* Compact Always-Visible Timer Strip */}
          <div className="flex items-center gap-2.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setTimerCreatorOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Timer className="w-3.5 h-3.5" />
              <span>{timers.length === 0 ? 'Kookwekker instellen' : '+ Wekker'}</span>
            </button>

            {timers.length === 0 ? (
              <div className="flex items-center gap-1.5 overflow-x-auto">
                <span className={`text-xs whitespace-nowrap hidden sm:inline ${mutedText}`}>
                  Snel starten:
                </span>
                {[5, 10, 15, 20, 30].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => startTimer(m * 60)}
                    className={`min-h-[36px] px-2.5 text-xs font-medium tabular-nums rounded-lg border ${borderCol} whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      darkKitchen
                        ? 'bg-[#222724] hover:bg-[#2C322E]'
                        : 'bg-zinc-50 hover:bg-zinc-100'
                    }`}
                  >
                    {m} min
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-2 overflow-x-auto flex-1">
                {timers.map((timer) => {
                  const pct =
                    timer.totalSeconds > 0
                      ? Math.max(
                          0,
                          Math.min(100, (timer.remainingSeconds / timer.totalSeconds) * 100)
                        )
                      : 0;
                  return (
                    <div
                      key={timer.id}
                      className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg border shrink-0 min-w-[235px] ${
                        timer.finished
                          ? 'bg-amber-50 border-amber-400 text-amber-950'
                          : darkKitchen
                            ? 'bg-[#222724] border-[#313834]'
                            : 'bg-zinc-50 border-zinc-200'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium truncate max-w-[120px]">
                            {timer.finished ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-amber-900">
                                <BellRing className="w-3 h-3" />
                                Klaar! · {timer.label}
                              </span>
                            ) : (
                              timer.label
                            )}
                          </span>
                          <span className="font-mono text-sm font-bold tabular-nums">
                            {formatCountdown(timer.remainingSeconds)}
                          </span>
                        </div>
                        <div
                          className={`h-1 rounded-full overflow-hidden ${
                            timer.finished
                              ? 'bg-amber-200'
                              : darkKitchen
                                ? 'bg-zinc-700'
                                : 'bg-zinc-200'
                          }`}
                        >
                          <div
                            className={`h-full transition-all duration-500 ${
                              timer.finished ? 'bg-amber-600' : 'bg-[#14532D]'
                            }`}
                            style={{ width: `${timer.finished ? 100 : pct}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleTimerRunning(timer.id)}
                          className="w-7 h-7 inline-flex items-center justify-center rounded-md bg-[#14532D] text-white hover:bg-[#166534] cursor-pointer"
                          aria-label={timer.running ? 'Pauzeer wekker' : 'Start wekker'}
                        >
                          {timer.running ? (
                            <Pause className="w-3 h-3" />
                          ) : (
                            <Play className="w-3 h-3" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => adjustTimerSeconds(timer.id, 60)}
                          className={`h-7 px-1.5 text-[10px] font-semibold tabular-nums rounded-md cursor-pointer ${
                            timer.finished
                              ? 'bg-amber-200/80 text-amber-950'
                              : `${subtleBg} hover:opacity-80`
                          }`}
                          title="1 minuut extra"
                        >
                          +1m
                        </button>
                        <button
                          type="button"
                          onClick={() => resetTimer(timer.id)}
                          className={`w-7 h-7 inline-flex items-center justify-center rounded-md cursor-pointer ${
                            timer.finished ? 'text-amber-900' : mutedText
                          }`}
                          title="Herstarten"
                          aria-label="Wekker herstarten"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeTimer(timer.id)}
                          className={`w-7 h-7 inline-flex items-center justify-center rounded-md cursor-pointer ${
                            timer.finished ? 'text-amber-900' : mutedText
                          }`}
                          title="Verwijderen"
                          aria-label="Wekker verwijderen"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </footer>

      {/* Add Extra Dish Picker Modal inside Cook Mode */}
      {addDishPickerOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAddDishPickerOpen(false);
          }}
        >
          <div
            className={`w-full max-w-md rounded-2xl border ${surfaceBg} shadow-xl overflow-hidden flex flex-col max-h-[80vh]`}
          >
            <div className={`px-5 py-4 border-b ${borderCol} flex items-center justify-between gap-2`}>
              <div>
                <h3 className="font-editorial text-lg font-semibold">Gerecht erbij nemen</h3>
                <p className={`text-xs ${mutedText}`}>
                  Kies een extra recept om tussen te swipen tijdens het koken
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddDishPickerOpen(false)}
                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg hover:bg-black/10 cursor-pointer"
                aria-label="Sluiten"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className={`p-3 border-b ${borderCol}`}>
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={dishSearch}
                  onChange={(e) => setDishSearch(e.target.value)}
                  placeholder="Zoek een gerecht..."
                  className={`w-full pl-9 pr-3 py-2 text-sm rounded-lg border ${borderCol} ${
                    darkKitchen ? 'bg-[#111312] text-white' : 'bg-zinc-50 text-zinc-950'
                  }`}
                />
              </div>
            </div>

            <div className="overflow-y-auto divide-y divide-zinc-100/20">
              {addableRecipes.length === 0 ? (
                <p className={`p-6 text-sm text-center ${mutedText}`}>
                  Geen andere recepten beschikbaar om toe te voegen.
                </p>
              ) : (
                addableRecipes.map((dish) => (
                  <button
                    key={dish.id}
                    type="button"
                    onClick={() => handleAddDishToSession(dish)}
                    className={`w-full px-5 py-3 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      darkKitchen ? 'hover:bg-[#222724]' : 'hover:bg-zinc-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{dish.title}</p>
                      <p className={`text-xs ${mutedText}`}>
                        {dish.category} · {dish.prepMinutes + dish.cookMinutes} min
                      </p>
                    </div>
                    <Plus className={`w-4 h-4 shrink-0 ${accentText}`} />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
