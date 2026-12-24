export const WORLD_W = 960;
export const WORLD_H = 560;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

export const BALL_RADIUS = 11;
export const CUP_RADIUS = 16;
export const MAX_DRAG_DISTANCE = 155;

export const MAX_SHOT_SPEED = 780; // px/sec in world coordinates
export const MIN_SHOT_SPEED = 45;
export const STOP_SPEED_THRESHOLD = 14;
export const CUP_CAPTURE_SPEED = 245;

export const PHYSICS_SUBSTEPS = 4;
export const HOLE_TIME_LIMIT_SEC = 75;
export const INTERMISSION_MS = 2800;
export const MAX_STROKES_OVER_PAR = 6;
export const HARD_MAX_STROKES = 12;

export const HOLE_COUNT_OPTIONS = [3, 6, 9, 18];

export const TEAM_MODES = {
  SOLO: 'solo',
  TEAM_2V2: '2v2',
  TEAM_3V3: '3v3',
};

export const TEAMS = {
  SOLO: 'solo',
  RED: 'red',
  BLUE: 'blue',
};

export const TEAM_META = {
  red: { id: 'red', label: 'Đội Đỏ', hex: '#ef4444', soft: '#fee2e2' },
  blue: { id: 'blue', label: 'Đội Xanh', hex: '#2563eb', soft: '#dbeafe' },
};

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
    id: 'easy',
    label: 'Dễ',
    aimNoiseRad: 0.14,
    powerNoise: 0.18,
    thinkDelayMs: 1100,
    sampleCount: 10,
  },
  medium: {
    id: 'medium',
    label: 'Trung bình',
    aimNoiseRad: 0.055,
    powerNoise: 0.08,
    thinkDelayMs: 850,
    sampleCount: 18,
  },
  hard: {
    id: 'hard',
    label: 'Khó',
    aimNoiseRad: 0.014,
    powerNoise: 0.025,
    thinkDelayMs: 650,
    sampleCount: 28,
  },
};

export const BOT_FUN_NAMES = [
  'Tiger Lỏ',
  'Gậy Vàng',
  'Bóng Bay Xa',
  'Chuyên Gia Par',
  'Cú Đánh Thần',
  'Vua Lỗ Cờ',
];

export function getStrokeCallout(strokes, par) {
  if (strokes === 1) {
    return { label: 'HOLE IN ONE!', tier: 'legendary' };
  }
  const diff = strokes - par;
  if (diff <= -2) return { label: 'EAGLE!', tier: 'great' };
  if (diff === -1) return { label: 'BIRDIE!', tier: 'good' };
  if (diff === 0) return { label: 'PAR', tier: 'par' };
  if (diff === 1) return { label: 'BOGEY', tier: 'bogey' };
  if (diff === 2) return { label: 'DOUBLE BOGEY', tier: 'over' };
  return { label: `+${diff}`, tier: 'over' };
}
