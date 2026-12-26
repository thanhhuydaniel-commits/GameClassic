export const GRID_COLS = 13;
export const GRID_ROWS = 11;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;

export const DURATION_OPTIONS = [60, 90, 120];
export const SET_OPTIONS = [1, 3, 5];

export const BOMB_FUSE_MS = 2200;
export const EXPLOSION_DURATION_MS = 480;
export const SUDDEN_DEATH_START_SEC = 20;
export const SUDDEN_DEATH_INTERVAL_MS = 450;
export const ROUND_COUNTDOWN_MS = 2400; // 3-2-1 (800ms each) before movement & bombs unlock
export const INTERMISSION_DURATION_MS = 2600;
export const MATCH_END_DELAY_MS = 2400; // Dramatic pause before showing Result leaderboard
export const SHIELD_INVULN_MS = 1200;
export const BOMB_SLIDE_SPEED = 9.5; // tiles per second

export const BASE_PLAYER_SPEED = 4.25; // tiles per second (snappy Boom Online feel)
export const SPEED_STEP = 0.55;
export const MAX_PLAYER_SPEED = 6.5;

export const BASE_MAX_BOMBS = 1;
export const MAX_BOMBS_CAP = 5;

export const BASE_BOMB_RANGE = 2;
export const MAX_BOMB_RANGE = 6;

export const POWERUP_DROP_CHANCE = 0.42;

export const TILE_TYPES = {
  EMPTY: 0,
  HARD: 1,
  SOFT: 2,
  SUDDEN: 3,
};

export const POWERUP_TYPES = {
  BOMB: 'bomb',
  RANGE: 'range',
  SPEED: 'speed',
  SHIELD: 'shield',
  KICK: 'kick',
  PIERCE: 'pierce',
};

export const POWERUP_META = {
  bomb: {
    type: 'bomb',
    label: '+1 Bom',
    short: '+BOM',
    weight: 26,
    hex: '#2563eb',
    soft: '#dbeafe',
    isSkill: false,
  },
  range: {
    type: 'range',
    label: '+Tầm nổ',
    short: '+TẦM',
    weight: 26,
    hex: '#ea580c',
    soft: '#ffedd5',
    isSkill: false,
  },
  speed: {
    type: 'speed',
    label: '+Tốc độ',
    short: '+TỐC',
    weight: 20,
    hex: '#16a34a',
    soft: '#dcfce7',
    isSkill: false,
  },
  shield: {
    type: 'shield',
    label: 'Khiên Năng Lượng',
    short: '+KHIÊN!',
    weight: 10,
    hex: '#06b6d4',
    soft: '#cffafe',
    isSkill: true,
  },
  kick: {
    type: 'kick',
    label: 'Đá Bom',
    short: 'ĐÁ BOM!',
    weight: 10,
    hex: '#a855f7',
    soft: '#f3e8ff',
    isSkill: true,
  },
  pierce: {
    type: 'pierce',
    label: 'Bom Xuyên Gạch',
    short: 'XUYÊN PHÁ!',
    weight: 8,
    hex: '#dc2626',
    soft: '#fee2e2',
    isSkill: true,
  },
};

export function pickWeightedPowerupType() {
  const entries = Object.values(POWERUP_META);
  const totalWeight = entries.reduce((sum, item) => sum + item.weight, 0);
  let roll = Math.random() * totalWeight;
  for (let i = 0; i < entries.length; i += 1) {
    roll -= entries[i].weight;
    if (roll <= 0) return entries[i].type;
  }
  return POWERUP_TYPES.BOMB;
}

export const MAP_THEMES = {
  meadow: {
    id: 'meadow',
    name: 'Cỏ Xanh Cổ Điển',
    badge: 'Cỏ Xanh',
    icon: '🌿',
    accentHex: '#16a34a',
    bgSoft: '#dcfce7',
    softDensity: 0.68,
    palette: {
      floorA: '#d9f2b4',
      floorB: '#cde9a3',
      hardTop: '#64748b',
      hardSide: '#334155',
      softTop: '#e07a3c',
      softSide: '#9a4319',
      border: '#1e293b',
      sudden: '#475569',
    },
  },
  desert: {
    id: 'desert',
    name: 'Sa Mạc Kim Tự Tháp',
    badge: 'Sa Mạc',
    icon: '🏜️',
    accentHex: '#d97706',
    bgSoft: '#fef3c7',
    softDensity: 0.62,
    palette: {
      floorA: '#fde68a',
      floorB: '#fcd34d',
      hardTop: '#b45309',
      hardSide: '#78350f',
      softTop: '#d97706',
      softSide: '#92400e',
      border: '#78350f',
      sudden: '#451a03',
    },
  },
  glacier: {
    id: 'glacier',
    name: 'Băng Giá Bắc Cực',
    badge: 'Băng Giá',
    icon: '❄️',
    accentHex: '#0284c7',
    bgSoft: '#e0f2fe',
    softDensity: 0.58,
    palette: {
      floorA: '#e0f2fe',
      floorB: '#bae6fd',
      hardTop: '#38bdf8',
      hardSide: '#0369a1',
      softTop: '#93c5fd',
      softSide: '#3b82f6',
      border: '#0c4a6e',
      sudden: '#1e3a8a',
    },
  },
  volcano: {
    id: 'volcano',
    name: 'Nham Thạch Núi Lửa',
    badge: 'Núi Lửa',
    icon: '🌋',
    accentHex: '#dc2626',
    bgSoft: '#fee2e2',
    softDensity: 0.65,
    palette: {
      floorA: '#3f3f46',
      floorB: '#27272a',
      hardTop: '#7f1d1d',
      hardSide: '#450a0a',
      softTop: '#ea580c',
      softSide: '#9a3412',
      border: '#991b1b',
      sudden: '#18181b',
    },
  },
  jungle: {
    id: 'jungle',
    name: 'Rừng Rậm Đền Cổ',
    badge: 'Đền Cổ',
    icon: '🏛️',
    accentHex: '#059669',
    bgSoft: '#d1fae5',
    softDensity: 0.66,
    palette: {
      floorA: '#a7f3d0',
      floorB: '#6ee7b7',
      hardTop: '#4d7c0f',
      hardSide: '#365314',
      softTop: '#92400e',
      softSide: '#57280a',
      border: '#14532d',
      sudden: '#1e293b',
    },
  },
};

export const MAP_LIST = Object.values(MAP_THEMES);
export const MAP_OPTIONS = ['random', ...MAP_LIST.map((m) => m.id)];

export const SPAWN_CORNERS = [
  { x: 1, y: 1 },
  { x: 11, y: 1 },
  { x: 1, y: 9 },
  { x: 11, y: 9 },
];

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

export const BOT_PROFILES = {
  easy: {
    label: 'Dễ',
    thinkIntervalMs: 300,
    bombChance: 0.42,
    dodgeLookaheadMs: 1400,
    mistakeChance: 0.28,
  },
  medium: {
    label: 'Trung bình',
    thinkIntervalMs: 180,
    bombChance: 0.68,
    dodgeLookaheadMs: 1900,
    mistakeChance: 0.1,
  },
  hard: {
    label: 'Khó',
    thinkIntervalMs: 110,
    bombChance: 0.9,
    dodgeLookaheadMs: 2400,
    mistakeChance: 0.02,
  },
};

export const BOT_FUN_NAMES = [
  'Thánh Đặt Nhầm',
  'Bom Xịt Pro',
  'Trùm Nổ Hũ',
  'Ninja Lựu Đạn',
  'Báo Thủ Boom',
];
