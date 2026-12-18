export const MAX_PLAYERS = 6;
export const MIN_PLAYERS = 2;

export const PLAYER_COLORS = [
  { id: 'red', label: 'Đỏ', hex: '#ef4444', soft: '#fee2e2' },
  { id: 'blue', label: 'Xanh dương', hex: '#2563eb', soft: '#dbeafe' },
  { id: 'orange', label: 'Cam', hex: '#ff7a00', soft: '#ffedd5' },
  { id: 'green', label: 'Xanh lá', hex: '#16a34a', soft: '#dcfce7' },
  { id: 'purple', label: 'Tím', hex: '#9333ea', soft: '#f3e8ff' },
  { id: 'pink', label: 'Hồng', hex: '#ec4899', soft: '#fce7f3' },
  { id: 'teal', label: 'Ngọc', hex: '#0d9488', soft: '#ccfbf1' },
  { id: 'yellow', label: 'Vàng', hex: '#eab308', soft: '#fef9c3' },
];

export const COLOR_BY_ID = Object.fromEntries(PLAYER_COLORS.map((c) => [c.id, c]));

export const TARGET_TYPES = {
  bronze: {
    type: 'bronze',
    label: 'Bia Đồng',
    points: 1,
    sizePx: 68,
    minLifetimeMs: 2100,
    maxLifetimeMs: 3200,
    weight: 42,
  },
  silver: {
    type: 'silver',
    label: 'Bia Bạc',
    points: 2,
    sizePx: 58,
    minLifetimeMs: 1600,
    maxLifetimeMs: 2500,
    weight: 28,
  },
  gold: {
    type: 'gold',
    label: 'Bia Vàng',
    points: 3,
    sizePx: 48,
    minLifetimeMs: 1150,
    maxLifetimeMs: 1850,
    weight: 14,
  },
  bomb: {
    type: 'bomb',
    label: 'Bom',
    points: -2,
    sizePx: 58,
    minLifetimeMs: 1700,
    maxLifetimeMs: 2900,
    weight: 16,
  },
};

export const SPAWN_TIMING = {
  minIntervalMs: 420,
  maxIntervalMs: 1050,
  maxActiveTargets: 6,
  doubleSpawnChance: 0.25,
};

export function randomBetween(min, max) {
  return Math.floor(min + Math.random() * (max - min + 1));
}

export const DURATION_OPTIONS = [15, 30, 45, 60];
export const SET_OPTIONS = [1, 3, 5];

export const BOT_PROFILES = {
  easy: {
    label: 'Dễ',
    minReactionMs: 720,
    maxReactionMs: 1350,
    hitChance: 0.58,
    bombMistakeChance: 0.14,
  },
  medium: {
    label: 'Trung bình',
    minReactionMs: 460,
    maxReactionMs: 900,
    hitChance: 0.78,
    bombMistakeChance: 0.06,
  },
  hard: {
    label: 'Khó',
    minReactionMs: 260,
    maxReactionMs: 560,
    hitChance: 0.92,
    bombMistakeChance: 0.015,
  },
};

export const BOT_FUN_NAMES = [
  'Thiện Xạ Mù',
  'Bắn Chim Pro',
  'Sniper Lỏ',
  'Tốc Độ Bàn Thờ',
  'Trùm Bắn Hụt',
];

export function pickWeightedTargetType() {
  const entries = Object.values(TARGET_TYPES);
  const totalWeight = entries.reduce((sum, t) => sum + t.weight, 0);
  let roll = Math.random() * totalWeight;
  for (const entry of entries) {
    roll -= entry.weight;
    if (roll <= 0) return entry.type;
  }
  return 'bronze';
}
