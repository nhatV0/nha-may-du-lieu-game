import type { SaveDataV1, ZoneId } from './types';

export const SAVE_STORAGE_KEY = 'nmdl_factory_save_v1';
export const TOTAL_LESSONS_ACTIVE = 13; // Bài 16..28
export const MAX_STARS_PER_STAGE = 3;
export const MAX_STARS_PER_LESSON = 9;
export const MAX_TOTAL_STARS = TOTAL_LESSONS_ACTIVE * MAX_STARS_PER_LESSON; // 117

const ZONE_LESSONS: Record<ZoneId, number[]> = {
  1: [16, 17, 18],
  2: [19, 20, 21],
  3: [22, 23, 24, 25],
  4: [26, 27, 28],
  5: [29, 30],
};

function createDefaultSave(): SaveDataV1 {
  const stageStars: Record<number, [number, number, number]> = {};
  for (let id = 16; id <= 28; id++) {
    stageStars[id] = [0, 0, 0];
  }
  return {
    version: 1,
    stageStars,
    currentLessonId: 16,
    teacherMode: false,
    soundEnabled: true,
    reducedMotionOverride: false,
    updatedAt: Date.now(),
  };
}

/** Migrate stars saved by legacy standalone HTML lessons (nmdl_bai17_stars_v1, nmdl_bai19_stars, etc.) */
function migrateLegacyKeys(target: SaveDataV1): boolean {
  let migrated = false;
  try {
    for (let id = 16; id <= 28; id++) {
      const candidates = [
        `nmdl_bai${id}_stars_v1`,
        `nmdl_bai${id}_stars`,
        `bai${id}_stars`,
      ];
      for (const key of candidates) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length === 3) {
            target.stageStars[id] = [
              Math.min(3, Math.max(0, Number(parsed[0]) || 0)),
              Math.min(3, Math.max(0, Number(parsed[1]) || 0)),
              Math.min(3, Math.max(0, Number(parsed[2]) || 0)),
            ];
            migrated = true;
          } else if (typeof parsed === 'number' && parsed > 0) {
            const capped = Math.min(9, Math.max(0, Math.round(parsed)));
            target.stageStars[id] = [
              Math.min(3, capped),
              Math.min(3, Math.max(0, capped - 3)),
              Math.min(3, Math.max(0, capped - 6)),
            ];
            migrated = true;
          } else if (parsed && typeof parsed === 'object') {
            const s1 = Number(parsed[1] ?? parsed.stage1 ?? 0);
            const s2 = Number(parsed[2] ?? parsed.stage2 ?? 0);
            const s3 = Number(parsed[3] ?? parsed.stage3 ?? 0);
            if (s1 + s2 + s3 > 0) {
              target.stageStars[id] = [
                Math.min(3, Math.max(0, s1)),
                Math.min(3, Math.max(0, s2)),
                Math.min(3, Math.max(0, s3)),
              ];
              migrated = true;
            }
          }
        } catch {
          // Ignore malformed legacy key
        }
      }
    }
  } catch {
    // Storage unavailable
  }
  return migrated;
}

export function loadSaveData(): SaveDataV1 {
  const fallback = createDefaultSave();
  try {
    const raw = localStorage.getItem(SAVE_STORAGE_KEY);
    if (!raw) {
      if (migrateLegacyKeys(fallback)) {
        persistSaveData(fallback);
      }
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<SaveDataV1>;
    if (!parsed || parsed.version !== 1 || !parsed.stageStars) {
      return fallback;
    }
    const merged = createDefaultSave();
    for (let id = 16; id <= 28; id++) {
      const tuple = parsed.stageStars[id];
      if (Array.isArray(tuple) && tuple.length === 3) {
        merged.stageStars[id] = [
          Math.min(3, Math.max(0, Number(tuple[0]) || 0)),
          Math.min(3, Math.max(0, Number(tuple[1]) || 0)),
          Math.min(3, Math.max(0, Number(tuple[2]) || 0)),
        ];
      }
    }
    merged.currentLessonId =
      typeof parsed.currentLessonId === 'number' && parsed.currentLessonId >= 16 && parsed.currentLessonId <= 28
        ? parsed.currentLessonId
        : 16;
    merged.teacherMode = Boolean(parsed.teacherMode);
    merged.soundEnabled = parsed.soundEnabled !== false;
    merged.reducedMotionOverride = Boolean(parsed.reducedMotionOverride);
    merged.updatedAt = Number(parsed.updatedAt) || Date.now();
    return merged;
  } catch {
    return fallback;
  }
}

export function persistSaveData(data: SaveDataV1): void {
  data.updatedAt = Date.now();
  try {
    localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Quota or private mode
  }
}

export function resetSaveData(): SaveDataV1 {
  const fresh = createDefaultSave();
  try {
    localStorage.removeItem(SAVE_STORAGE_KEY);
    localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(fresh));
  } catch {
    // Ignore storage error
  }
  return fresh;
}

export function getLessonStars(data: SaveDataV1, lessonId: number): number {
  const tuple = data.stageStars[lessonId];
  if (!tuple) return 0;
  return tuple[0] + tuple[1] + tuple[2];
}

/** Normalize 0..9 lesson stars into 0..3 Angry-Birds map stars for compact pad display */
export function getMapPadStars(data: SaveDataV1, lessonId: number): number {
  const total = getLessonStars(data, lessonId);
  if (total >= 8) return 3;
  if (total >= 4) return 2;
  if (total >= 1) return 1;
  return 0;
}

export function getTotalStars(data: SaveDataV1): number {
  let sum = 0;
  for (let id = 16; id <= 28; id++) {
    sum += getLessonStars(data, id);
  }
  return sum;
}

export function recordStageStars(
  data: SaveDataV1,
  lessonId: number,
  stageIndex: 1 | 2 | 3,
  stars: number
): SaveDataV1 {
  if (lessonId < 16 || lessonId > 28) return data;
  const clamped = Math.min(3, Math.max(0, Math.round(stars)));
  const current = data.stageStars[lessonId] || [0, 0, 0];
  // Never penalize / never lose earned stars (mild encouragement rule from plan-game)
  current[stageIndex - 1] = Math.max(current[stageIndex - 1], clamped);
  data.stageStars[lessonId] = current;
  persistSaveData(data);
  return data;
}

export function isLessonUnlocked(data: SaveDataV1, lessonId: number, soon?: boolean): boolean {
  if (soon) return false;
  if (data.teacherMode) return true;
  if (lessonId <= 16) return true;
  // Unlock next lesson sequentially once student earns at least 1 star in previous lesson
  return getLessonStars(data, lessonId - 1) >= 1;
}

export function getZoneBadgeStatus(data: SaveDataV1): Record<1 | 2 | 3 | 4, boolean> {
  const check = (z: 1 | 2 | 3 | 4) =>
    ZONE_LESSONS[z].every((id) => getLessonStars(data, id) >= 7);
  return {
    1: check(1),
    2: check(2),
    3: check(3),
    4: check(4),
  };
}
