export interface DetectedDuration {
  id: string;
  label: string;
  seconds: number;
  rawMatch: string;
}

function parseDutchNumber(raw: string): number {
  const cleaned = raw.trim().toLowerCase().replace(',', '.');
  if (cleaned === 'een' || cleaned === 'één') return 1;
  if (cleaned === 'half' || cleaned === 'halve') return 0.5;
  if (cleaned === 'anderhalf' || cleaned === 'anderhalve') return 1.5;
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export function formatDurationBadge(totalSeconds: number): string {
  const secs = Math.max(1, Math.round(totalSeconds));
  if (secs < 60) return `${secs} sec`;
  const hours = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const remSecs = secs % 60;
  if (hours > 0 && mins > 0) return `${hours} u ${mins} min`;
  if (hours > 0) return `${hours} uur`;
  if (remSecs > 0) return `${mins}m ${remSecs}s`;
  return `${mins} min`;
}

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

/**
 * Detecteert kooktijden in Nederlandstalige bereidingsstappen, zoals:
 * - "20 minuten", "5 min", "15 à 20 minuten", "10-15 min", "2 tot 3 uur"
 * - "1 uur en 30 minuten", "2u30", "1,5 uur", "anderhalf uur"
 * - "een half uur", "een kwartier", "45 seconden"
 * Bij een bereik (bv. 15–20 min) wordt de ondergrens als timer gebruikt zodat niets aanbrandt.
 */
export function extractStepDurations(stepText: string): DetectedDuration[] {
  if (!stepText || !stepText.trim()) return [];

  const found: DetectedDuration[] = [];
  const occupiedRanges: [number, number][] = [];

  const isOverlapping = (start: number, end: number) =>
    occupiedRanges.some(([s, e]) => start < e && end > s);

  const register = (start: number, end: number, seconds: number, rawMatch: string, label?: string) => {
    const rounded = Math.round(seconds);
    if (rounded < 5 || rounded > 12 * 3600) return;
    if (isOverlapping(start, end)) return;
    occupiedRanges.push([start, end]);
    found.push({
      id: `dur_${start}_${rounded}`,
      label: label || formatDurationBadge(rounded),
      seconds: rounded,
      rawMatch: rawMatch.trim(),
    });
  };

  // 1. Compound hours + minutes: "1 uur en 30 minuten", "2 uur 15 min", "1u30"
  const compoundRegex =
    /\b(\d{1,2})\s*(?:uur|uren|u)\s*(?:en\s*)?(\d{1,2})\s*(?:minuten|minuut|min\.?)?\b/gi;
  for (const match of stepText.matchAll(compoundRegex)) {
    const idx = match.index ?? 0;
    const h = Number.parseInt(match[1], 10);
    const m = Number.parseInt(match[2], 10);
    if (h > 0 && m > 0 && m < 60) {
      // Avoid matching "2 u 3" without "min" unless "2u30" style (2 digits for minutes)
      const hasMinUnit = /min/i.test(match[0]);
      if (hasMinUnit || match[2].length === 2) {
        register(idx, idx + match[0].length, h * 3600 + m * 60, match[0]);
      }
    }
  }

  // 2. Dutch idiomatic phrases: "anderhalf uur", "half uur", "kwartier"
  const idiomRegex =
    /\b(anderhal(?:f|ve)\s+uur|(?:een\s+)?hal(?:f|ve)\s+uur|(\d+)\s+kwartier|(?:een\s+)?kwartier)\b/gi;
  for (const match of stepText.matchAll(idiomRegex)) {
    const idx = match.index ?? 0;
    const lower = match[0].toLowerCase();
    if (lower.includes('anderhal')) {
      register(idx, idx + match[0].length, 90 * 60, match[0], '1 u 30 min');
    } else if (lower.includes('hal')) {
      register(idx, idx + match[0].length, 30 * 60, match[0], '30 min');
    } else if (match[2]) {
      const quarters = Number.parseInt(match[2], 10);
      if (quarters > 0 && quarters <= 8) {
        register(idx, idx + match[0].length, quarters * 15 * 60, match[0]);
      }
    } else if (lower.includes('kwartier')) {
      register(idx, idx + match[0].length, 15 * 60, match[0], '15 min');
    }
  }

  // 3. Ranges: "15 à 20 minuten", "10-15 min", "2 tot 3 uur", "1,5 à 2 uur"
  const rangeRegex =
    /\b(\d+(?:[.,]\d+)?)\s*(?:-|–|—|à|a|tot)\s*(\d+(?:[.,]\d+)?)\s*(uur|uren|u\b|minuten|minuut|min\.?|seconden|seconde|sec\.?)\b/gi;
  for (const match of stepText.matchAll(rangeRegex)) {
    const idx = match.index ?? 0;
    const low = parseDutchNumber(match[1]);
    const high = parseDutchNumber(match[2]);
    const unit = match[3].toLowerCase();
    const multiplier = unit.startsWith('u') ? 3600 : unit.startsWith('sec') ? 1 : 60;
    if (low > 0 && high >= low) {
      const unitShort = unit.startsWith('u') ? 'uur' : unit.startsWith('sec') ? 'sec' : 'min';
      register(
        idx,
        idx + match[0].length,
        low * multiplier,
        match[0],
        `${match[1]}–${match[2]} ${unitShort}`
      );
    }
  }

  // 4. Single durations: "20 minuten", "1,5 uur", "45 sec", "2 u"
  const singleRegex =
    /\b(\d+(?:[.,]\d+)?|een|één)\s*(uur|uren|minuten|minuut|min\.?|seconden|seconde|sec\.?)\b/gi;
  for (const match of stepText.matchAll(singleRegex)) {
    const idx = match.index ?? 0;
    const val = parseDutchNumber(match[1]);
    const unit = match[2].toLowerCase();
    const multiplier = unit.startsWith('u') ? 3600 : unit.startsWith('sec') ? 1 : 60;
    if (val > 0) {
      register(idx, idx + match[0].length, val * multiplier, match[0]);
    }
  }

  // Sort by appearance in the sentence and deduplicate identical durations
  found.sort((a, b) => {
    const aPos = Number.parseInt(a.id.split('_')[1] || '0', 10);
    const bPos = Number.parseInt(b.id.split('_')[1] || '0', 10);
    return aPos - bPos;
  });

  const seenSeconds = new Set<number>();
  return found.filter((item) => {
    if (seenSeconds.has(item.seconds)) return false;
    seenSeconds.add(item.seconds);
    return true;
  });
}

/**
 * Speelt een zacht, helder drietonig keukensignaal af via de Web Audio API.
 */
export function playTimerChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [587.33, 783.99, 1046.5]; // D5, G5, C6

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 0.55);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.6);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1500);
  } catch {
    // Audio playback blocked or unavailable; visual alert remains active
  }
}
