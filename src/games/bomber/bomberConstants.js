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
export const INTERMISSION_DURATION_MS = 2600;

export const BASE_PLAYER_SPEED = 3.8; // tiles per second
export const SPEED_STEP = 0.55;
export const MAX_PLAYER_SPEED = 6.0;

export const BASE_MAX_BOMBS = 1;
export const MAX_BOMBS_CAP = 5;

export const BASE_BOMB_RANGE = 2;
export const MAX_BOMB_RANGE = 6;

export const POWERUP_DROP_CHANCE = 0.36;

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
};

export const POWERUP_META = {
  bomb: { type: 'bomb', label: '+1 Bom', short: '+BOM' },
  range: { type: 'range', label: '+Tầm nổ', short: '+TẦM' },
  speed: { type: 'speed', label: '+Tốc độ', short: '+TỐC' },
};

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
