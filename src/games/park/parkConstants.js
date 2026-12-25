export const WORLD_W = 960;
export const WORLD_H = 540;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const TOTAL_LEVELS = 15;

export const PLAYER_W = 28;
export const PLAYER_H = 30;

export const MOVE_SPEED = 220;      // px/sec
export const JUMP_VEL = -495;       // px/sec (max jump height ~95.7px; 2-stack reach ~125.7px)
export const GRAVITY = 1280;        // px/sec^2
export const MAX_FALL_SPEED = 780;  // px/sec
export const SPRING_VEL = -715;     // px/sec (max spring height ~200px)
export const BOX_SPEED = 115;       // px/sec

export const COYOTE_MS = 95;
export const JUMP_BUFFER_MS = 100;
export const CRUMBLE_BREAK_MS = 650;
export const CRUMBLE_RESPAWN_MS = 3200;
export const RESET_DELAY_MS = 400;
export const LEVEL_CLEAR_DELAY_MS = 1100;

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

export const LINK_COLORS = {
  A: '#ef4444',
  B: '#2563eb',
  C: '#16a34a',
  D: '#a855f7',
};
