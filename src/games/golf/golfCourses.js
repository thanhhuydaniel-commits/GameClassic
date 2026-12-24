import { WORLD_W, WORLD_H } from './golfConstants.js';

const DEFAULT_BOUNDS = { x: 40, y: 40, w: WORLD_W - 80, h: WORLD_H - 80 };

/**
 * 18 creative, balanced Mini Golf courses in 960x560 world coordinates across 7 themes.
 * Every course has clean playable corridors, tested hazards, and deterministic movers.
 */
export const GOLF_COURSES = [
  // Hole 1: Meadow Warmup (Par 2) — gentle wall + 45° corner deflector
  {
    id: 1,
    name: 'Đồng Cỏ Khởi Động',
    par: 2,
    theme: 'meadow',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 150, y: 280 },
    cup: { x: 810, y: 280 },
    walls: [
      { x: 455, y: 225, w: 32, h: 110 },
    ],
    segments: [
      { x1: 860, y1: 40, x2: 920, y2: 100 },
      { x1: 860, y1: 520, x2: 920, y2: 460 },
    ],
    movers: [],
    boosts: [],
    sand: [
      { x: 420, y: 80, w: 100, h: 75 },
    ],
    water: [],
    portals: [],
  },

  // Hole 2: Bank Shot Corner (Par 3) — L-shape dogleg with angled reflectors
  {
    id: 2,
    name: 'Góc Phản Xạ',
    par: 3,
    theme: 'meadow',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 145, y: 435 },
    cup: { x: 785, y: 135 },
    walls: [
      { x: 310, y: 230, w: 340, h: 42 },
      { x: 310, y: 272, w: 42, h: 248 },
    ],
    segments: [
      { x1: 40, y1: 125, x2: 125, y2: 40 },
      { x1: 835, y1: 40, x2: 920, y2: 125 },
      { x1: 840, y1: 520, x2: 920, y2: 440 },
    ],
    movers: [],
    boosts: [
      { x: 145, y: 150, w: 110, h: 52, vx: 380, vy: 0 },
    ],
    sand: [
      { x: 560, y: 80, w: 115, h: 70 },
    ],
    water: [],
    portals: [],
  },

  // Hole 3: Desert Sand Trap (Par 3) — bunkers flanking a narrow fairway + bank walls
  {
    id: 3,
    name: 'Bẫy Cát Sa Mạc',
    par: 3,
    theme: 'desert',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 130, y: 280 },
    cup: { x: 825, y: 280 },
    walls: [
      { x: 320, y: 40, w: 34, h: 175 },
      { x: 320, y: 345, w: 34, h: 175 },
      { x: 610, y: 175, w: 34, h: 210 },
    ],
    segments: [
      { x1: 770, y1: 40, x2: 920, y2: 165 },
      { x1: 770, y1: 520, x2: 920, y2: 395 },
    ],
    movers: [],
    boosts: [],
    sand: [
      { x: 380, y: 225, w: 185, h: 110 },
      { x: 660, y: 75, w: 105, h: 85 },
      { x: 660, y: 400, w: 105, h: 85 },
    ],
    water: [],
    portals: [],
  },

  // Hole 4: Sliding Stone Gates (Par 3) — dual sliding movers + boost strip
  {
    id: 4,
    name: 'Cửa Trượt Đá',
    par: 3,
    theme: 'desert',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 125, y: 280 },
    cup: { x: 830, y: 280 },
    walls: [
      { x: 260, y: 40, w: 28, h: 120 },
      { x: 260, y: 400, w: 28, h: 120 },
      { x: 670, y: 40, w: 28, h: 120 },
      { x: 670, y: 400, w: 28, h: 120 },
    ],
    segments: [],
    movers: [
      { type: 'slider', x: 365, y: 220, w: 28, h: 120, dx: 0, dy: 115, speed: 0.0021, phase: 0 },
      { type: 'slider', x: 565, y: 220, w: 28, h: 120, dx: 0, dy: 115, speed: 0.0021, phase: Math.PI },
    ],
    boosts: [
      { x: 430, y: 254, w: 96, h: 52, vx: 420, vy: 0 },
    ],
    sand: [
      { x: 425, y: 75, w: 110, h: 65 },
      { x: 425, y: 420, w: 110, h: 65 },
    ],
    water: [],
    portals: [],
  },

  // Hole 5: Glacial Water Bridge (Par 3) — water moat with twin safe lanes & boosts
  {
    id: 5,
    name: 'Hồ Băng Trơn',
    par: 3,
    theme: 'glacier',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 130, y: 280 },
    cup: { x: 825, y: 280 },
    walls: [
      { x: 690, y: 215, w: 28, h: 130 },
    ],
    segments: [
      { x1: 850, y1: 40, x2: 920, y2: 115 },
      { x1: 850, y1: 520, x2: 920, y2: 445 },
    ],
    movers: [],
    boosts: [
      { x: 375, y: 92, w: 160, h: 48, vx: 440, vy: 0 },
      { x: 375, y: 420, w: 160, h: 48, vx: 440, vy: 0 },
    ],
    sand: [],
    water: [
      { x: 335, y: 170, w: 250, h: 220 },
    ],
    portals: [],
  },

  // Hole 6: Space Portals (Par 3) — paired portals leaping across a water channel
  {
    id: 6,
    name: 'Cổng Không Gian',
    par: 3,
    theme: 'glacier',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 135, y: 420 },
    cup: { x: 815, y: 145 },
    walls: [
      { x: 468, y: 40, w: 28, h: 145 },
      { x: 468, y: 375, w: 28, h: 145 },
    ],
    segments: [
      { x1: 40, y1: 110, x2: 110, y2: 40 },
      { x1: 850, y1: 520, x2: 920, y2: 450 },
    ],
    movers: [
      { type: 'slider', x: 640, y: 210, w: 26, h: 105, dx: 0, dy: 95, speed: 0.0022, phase: 0.5 },
    ],
    boosts: [],
    sand: [
      { x: 735, y: 260, w: 115, h: 75 },
    ],
    water: [
      { x: 420, y: 185, w: 124, h: 190 },
    ],
    portals: [
      { id: 'pA', ax: 270, ay: 145, bx: 700, by: 415, r: 22, color: '#8b5cf6' },
    ],
  },

  // Hole 7: Volcano Windmill (Par 4) — central rotating spinner + angled lava bumpers
  {
    id: 7,
    name: 'Cối Xay Nham Thạch',
    par: 4,
    theme: 'volcano',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 120, y: 280 },
    cup: { x: 835, y: 280 },
    walls: [
      { x: 255, y: 165, w: 30, h: 230 },
      { x: 675, y: 40, w: 30, h: 165 },
      { x: 675, y: 355, w: 30, h: 165 },
    ],
    segments: [
      { x1: 40, y1: 120, x2: 130, y2: 40 },
      { x1: 40, y1: 440, x2: 130, y2: 520 },
      { x1: 835, y1: 40, x2: 920, y2: 120 },
      { x1: 835, y1: 520, x2: 920, y2: 440 },
    ],
    movers: [
      { type: 'spinner', cx: 480, cy: 280, length: 190, thickness: 22, angularSpeed: 0.0017, phase: 0 },
    ],
    boosts: [
      { x: 305, y: 78, w: 110, h: 44, vx: 380, vy: 80 },
      { x: 305, y: 438, w: 110, h: 44, vx: 380, vy: -80 },
    ],
    sand: [
      { x: 560, y: 80, w: 90, h: 85 },
      { x: 560, y: 395, w: 90, h: 85 },
    ],
    water: [],
    portals: [],
  },

  // Hole 8: Rocket Corridor (Par 4) — boost chain, portal shortcut & water trap
  {
    id: 8,
    name: 'Hành Lang Tên Lửa',
    par: 4,
    theme: 'volcano',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 120, y: 115 },
    cup: { x: 140, y: 445 },
    walls: [
      { x: 40, y: 262, w: 690, h: 36 },
      { x: 510, y: 40, w: 30, h: 130 },
    ],
    segments: [
      { x1: 830, y1: 40, x2: 920, y2: 130 },
      { x1: 830, y1: 520, x2: 920, y2: 430 },
    ],
    movers: [
      { type: 'slider', x: 430, y: 355, w: 28, h: 95, dx: 0, dy: 55, speed: 0.0025, phase: 0 },
    ],
    boosts: [
      { x: 245, y: 92, w: 175, h: 52, vx: 480, vy: 0 },
      { x: 565, y: 416, w: 175, h: 52, vx: -480, vy: 0 },
    ],
    sand: [
      { x: 265, y: 365, w: 115, h: 115 },
    ],
    water: [
      { x: 755, y: 200, w: 165, h: 160 },
    ],
    portals: [
      { id: 'pB', ax: 710, ay: 115, bx: 700, by: 445, r: 22, color: '#06b6d4' },
    ],
  },

  // Hole 9: Grand Finale Arena (Par 5) — every mechanic combined!
  {
    id: 9,
    name: 'Đấu Trường Chung Kết',
    par: 5,
    theme: 'sunset',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 115, y: 445 },
    cup: { x: 840, y: 115 },
    walls: [
      { x: 240, y: 205, w: 30, h: 315 },
      { x: 685, y: 40, w: 30, h: 315 },
    ],
    segments: [
      { x1: 40, y1: 120, x2: 120, y2: 40 },
      { x1: 840, y1: 520, x2: 920, y2: 440 },
    ],
    movers: [
      { type: 'spinner', cx: 475, cy: 280, length: 165, thickness: 20, angularSpeed: -0.0019, phase: 0.7 },
      { type: 'slider', x: 765, y: 220, w: 110, h: 24, dx: 40, dy: 0, speed: 0.0023, phase: 0 },
    ],
    boosts: [
      { x: 96, y: 160, w: 54, h: 145, vx: 0, vy: -430 },
      { x: 790, y: 310, w: 54, h: 135, vx: 0, vy: -430 },
    ],
    sand: [
      { x: 310, y: 78, w: 115, h: 70 },
      { x: 525, y: 412, w: 115, h: 70 },
    ],
    water: [
      { x: 300, y: 410, w: 150, h: 110 },
      { x: 500, y: 40, w: 150, h: 110 },
    ],
    portals: [
      { id: 'pC', ax: 165, ay: 95, bx: 595, by: 455, r: 21, color: '#ec4899' },
    ],
  },

  // Hole 10: Jungle Zigzag (Par 3)
  {
    id: 10,
    name: 'Rừng Rậm Rích Rắc',
    par: 3,
    theme: 'jungle',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 115, y: 430 },
    cup: { x: 830, y: 135 },
    walls: [
      { x: 265, y: 205, w: 30, h: 315 },
      { x: 525, y: 40, w: 30, h: 280 },
      { x: 735, y: 245, w: 30, h: 275 },
    ],
    segments: [
      { x1: 40, y1: 125, x2: 125, y2: 40 },
      { x1: 555, y1: 520, x2: 645, y2: 430 },
      { x1: 835, y1: 40, x2: 920, y2: 125 },
    ],
    movers: [],
    boosts: [
      { x: 110, y: 165, w: 54, h: 125, vx: 0, vy: -410 },
    ],
    sand: [
      { x: 350, y: 80, w: 120, h: 75 },
      { x: 590, y: 290, w: 100, h: 80 },
    ],
    water: [
      { x: 355, y: 385, w: 130, h: 100 },
    ],
    portals: [],
  },

  // Hole 11: Swaying Bamboo Bridge (Par 3)
  {
    id: 11,
    name: 'Cầu Tre Lắc Lư',
    par: 3,
    theme: 'jungle',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 120, y: 280 },
    cup: { x: 835, y: 280 },
    walls: [],
    segments: [
      { x1: 835, y1: 40, x2: 920, y2: 135 },
      { x1: 835, y1: 520, x2: 920, y2: 425 },
    ],
    movers: [
      { type: 'slider', x: 445, y: 248, w: 28, h: 64, dx: 95, dy: 0, speed: 0.0021, phase: 0 },
    ],
    boosts: [
      { x: 280, y: 256, w: 80, h: 48, vx: 390, vy: 0 },
    ],
    sand: [
      { x: 705, y: 80, w: 95, h: 75 },
      { x: 705, y: 405, w: 95, h: 75 },
    ],
    water: [
      { x: 265, y: 40, w: 390, h: 175 },
      { x: 265, y: 345, w: 390, h: 175 },
    ],
    portals: [],
  },

  // Hole 12: Portal Maze Chambers (Par 3)
  {
    id: 12,
    name: 'Mê Cung Cổng Dịch Chuyển',
    par: 3,
    theme: 'neon',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 140, y: 120 },
    cup: { x: 805, y: 425 },
    walls: [
      { x: 320, y: 40, w: 28, h: 480 },
      { x: 612, y: 40, w: 28, h: 480 },
    ],
    segments: [
      { x1: 40, y1: 440, x2: 120, y2: 520 },
      { x1: 840, y1: 40, x2: 920, y2: 120 },
    ],
    movers: [],
    boosts: [
      { x: 454, y: 215, w: 52, h: 120, vx: 0, vy: 430 },
    ],
    sand: [
      { x: 75, y: 245, w: 105, h: 75 },
      { x: 745, y: 235, w: 120, h: 75 },
    ],
    water: [
      { x: 380, y: 230, w: 60, h: 100 },
      { x: 520, y: 230, w: 60, h: 100 },
    ],
    portals: [
      { id: 'pD1', ax: 215, ay: 420, bx: 480, by: 125, r: 22, color: '#8b5cf6' },
      { id: 'pD2', ax: 480, ay: 430, bx: 755, by: 125, r: 22, color: '#06b6d4' },
    ],
  },

  // Hole 13: Pinball Arena (Par 4)
  {
    id: 13,
    name: 'Đấu Trường Pinball',
    par: 4,
    theme: 'neon',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 125, y: 280 },
    cup: { x: 830, y: 280 },
    walls: [
      { x: 255, y: 120, w: 26, h: 75 },
      { x: 255, y: 365, w: 26, h: 75 },
      { x: 680, y: 120, w: 26, h: 75 },
      { x: 680, y: 365, w: 26, h: 75 },
    ],
    segments: [
      { x1: 480, y1: 185, x2: 575, y2: 280 },
      { x1: 575, y1: 280, x2: 480, y2: 375 },
      { x1: 480, y1: 375, x2: 385, y2: 280 },
      { x1: 385, y1: 280, x2: 480, y2: 185 },
      { x1: 40, y1: 130, x2: 130, y2: 40 },
      { x1: 40, y1: 430, x2: 130, y2: 520 },
      { x1: 830, y1: 40, x2: 920, y2: 130 },
      { x1: 830, y1: 520, x2: 920, y2: 430 },
    ],
    movers: [],
    boosts: [
      { x: 400, y: 74, w: 160, h: 48, vx: 490, vy: 0 },
      { x: 400, y: 438, w: 160, h: 48, vx: 490, vy: 0 },
    ],
    sand: [
      { x: 610, y: 245, w: 95, h: 70 },
    ],
    water: [],
    portals: [],
  },

  // Hole 14: Twin Arctic Spinners (Par 4)
  {
    id: 14,
    name: 'Cối Xay Đôi Bắc Cực',
    par: 4,
    theme: 'glacier',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 115, y: 280 },
    cup: { x: 840, y: 280 },
    walls: [],
    segments: [
      { x1: 40, y1: 125, x2: 125, y2: 40 },
      { x1: 40, y1: 435, x2: 125, y2: 520 },
      { x1: 835, y1: 40, x2: 920, y2: 125 },
      { x1: 835, y1: 520, x2: 920, y2: 435 },
    ],
    movers: [
      { type: 'spinner', cx: 345, cy: 280, length: 160, thickness: 20, angularSpeed: 0.0018, phase: 0 },
      { type: 'spinner', cx: 615, cy: 280, length: 160, thickness: 20, angularSpeed: -0.0018, phase: Math.PI / 2 },
    ],
    boosts: [
      { x: 435, y: 256, w: 90, h: 48, vx: 400, vy: 0 },
    ],
    sand: [
      { x: 430, y: 140, w: 100, h: 55 },
      { x: 430, y: 365, w: 100, h: 55 },
    ],
    water: [
      { x: 270, y: 40, w: 420, h: 80 },
      { x: 270, y: 440, w: 420, h: 80 },
    ],
    portals: [],
  },

  // Hole 15: Pyramid Oasis (Par 4)
  {
    id: 15,
    name: 'Kim Tự Tháp Ốc Đảo',
    par: 4,
    theme: 'desert',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 120, y: 445 },
    cup: { x: 835, y: 115 },
    walls: [
      { x: 425, y: 225, w: 110, h: 110 },
      { x: 245, y: 40, w: 28, h: 140 },
      { x: 687, y: 380, w: 28, h: 140 },
    ],
    segments: [
      { x1: 375, y1: 280, x2: 480, y2: 175 },
      { x1: 480, y1: 175, x2: 585, y2: 280 },
    ],
    movers: [],
    boosts: [
      { x: 110, y: 165, w: 52, h: 150, vx: 0, vy: -430 },
      { x: 795, y: 225, w: 52, h: 150, vx: 0, vy: -430 },
    ],
    sand: [
      { x: 295, y: 365, w: 160, h: 95 },
      { x: 525, y: 105, w: 140, h: 85 },
    ],
    water: [
      { x: 505, y: 385, w: 135, h: 95 },
    ],
    portals: [],
  },

  // Hole 16: Lava Cascade (Par 4)
  {
    id: 16,
    name: 'Thác Dung Nham',
    par: 4,
    theme: 'volcano',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 120, y: 280 },
    cup: { x: 835, y: 280 },
    walls: [],
    segments: [
      { x1: 835, y1: 40, x2: 920, y2: 125 },
      { x1: 835, y1: 520, x2: 920, y2: 435 },
    ],
    movers: [
      { type: 'slider', x: 675, y: 225, w: 26, h: 105, dx: 0, dy: 105, speed: 0.0023, phase: 0 },
    ],
    boosts: [
      { x: 495, y: 256, w: 100, h: 48, vx: 420, vy: 0 },
    ],
    sand: [
      { x: 730, y: 80, w: 105, h: 75 },
      { x: 730, y: 405, w: 105, h: 75 },
    ],
    water: [
      { x: 350, y: 40, w: 260, h: 145 },
      { x: 350, y: 375, w: 260, h: 145 },
      { x: 235, y: 215, w: 80, h: 130 },
    ],
    portals: [
      { id: 'pE', ax: 210, ay: 110, bx: 410, by: 280, r: 22, color: '#f97316' },
    ],
  },

  // Hole 17: Jet Boost Highway (Par 4)
  {
    id: 17,
    name: 'Đường Đua Phản Lực',
    par: 4,
    theme: 'neon',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 115, y: 115 },
    cup: { x: 840, y: 440 },
    walls: [
      { x: 40, y: 205, w: 625, h: 28 },
      { x: 295, y: 340, w: 625, h: 28 },
    ],
    segments: [
      { x1: 830, y1: 40, x2: 920, y2: 125 },
      { x1: 40, y1: 430, x2: 125, y2: 520 },
    ],
    movers: [
      { type: 'slider', x: 560, y: 80, w: 24, h: 68, dx: 0, dy: 28, speed: 0.0028, phase: 0 },
      { type: 'slider', x: 215, y: 252, w: 24, h: 52, dx: 0, dy: 16, speed: 0.0028, phase: Math.PI },
    ],
    boosts: [
      { x: 235, y: 98, w: 220, h: 48, vx: 500, vy: 0 },
      { x: 380, y: 258, w: 220, h: 48, vx: -500, vy: 0 },
      { x: 410, y: 418, w: 220, h: 48, vx: 500, vy: 0 },
    ],
    sand: [
      { x: 675, y: 405, w: 95, h: 75 },
    ],
    water: [],
    portals: [],
  },

  // Hole 18: Championship Summit Finale (Par 5)
  {
    id: 18,
    name: 'Đỉnh Cao Vô Địch',
    par: 5,
    theme: 'sunset',
    bounds: { ...DEFAULT_BOUNDS },
    tee: { x: 115, y: 280 },
    cup: { x: 845, y: 280 },
    walls: [
      { x: 245, y: 40, w: 26, h: 155 },
      { x: 245, y: 365, w: 26, h: 155 },
      { x: 695, y: 40, w: 26, h: 145 },
      { x: 695, y: 375, w: 26, h: 145 },
    ],
    segments: [
      { x1: 40, y1: 120, x2: 120, y2: 40 },
      { x1: 40, y1: 440, x2: 120, y2: 520 },
      { x1: 840, y1: 40, x2: 920, y2: 120 },
      { x1: 840, y1: 520, x2: 920, y2: 440 },
    ],
    movers: [
      { type: 'spinner', cx: 385, cy: 205, length: 125, thickness: 18, angularSpeed: 0.002, phase: 0 },
      { type: 'spinner', cx: 565, cy: 355, length: 125, thickness: 18, angularSpeed: -0.002, phase: 1.0 },
      { type: 'slider', x: 755, y: 235, w: 22, h: 90, dx: 0, dy: 80, speed: 0.0024, phase: 0 },
    ],
    boosts: [
      { x: 180, y: 258, w: 95, h: 44, vx: 440, vy: 0 },
    ],
    sand: [
      { x: 455, y: 250, w: 70, h: 60 },
    ],
    water: [
      { x: 335, y: 410, w: 135, h: 85 },
      { x: 500, y: 65, w: 135, h: 85 },
    ],
    portals: [
      { id: 'pF1', ax: 135, ay: 95, bx: 615, by: 200, r: 21, color: '#ec4899' },
      { id: 'pF2', ax: 135, ay: 465, bx: 625, by: 455, r: 21, color: '#8b5cf6' },
    ],
  },
];

const COURSE_BY_ID = new Map(GOLF_COURSES.map((c) => [c.id, c]));

export function getCoursesByIds(ids) {
  const list = Array.isArray(ids)
    ? ids
    : String(ids || '')
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n));
  const resolved = list.map((id) => COURSE_BY_ID.get(Number(id))).filter(Boolean);
  return resolved.length > 0 ? resolved : GOLF_COURSES.slice(0, 6);
}

export function getCoursesForCount(count = 6, { randomize = true } = {}) {
  if (count === 18) {
    return GOLF_COURSES.slice(0, 18);
  }
  const safeCount = count === 3 ? 3 : count === 9 ? 9 : 6;

  if (!randomize) {
    if (safeCount === 3) return [GOLF_COURSES[0], GOLF_COURSES[5], GOLF_COURSES[12]];
    if (safeCount === 9) {
      return [0, 2, 4, 6, 9, 11, 13, 15, 17].map((idx) => GOLF_COURSES[idx]);
    }
    return [0, 3, 5, 10, 12, 17].map((idx) => GOLF_COURSES[idx]);
  }

  // Pick a balanced random subset from all 18 holes, gently ordered by Par ascending
  const pool = GOLF_COURSES.slice();
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, safeCount).sort((a, b) => a.par - b.par);
}

/**
 * Deterministic mover geometry shared identically by GolfModel (collision) & GolfView (Canvas rendering).
 */
export function evaluateMoverGeometry(mover, elapsedMs = 0) {
  if (mover.type === 'spinner') {
    const angle = (mover.phase || 0) + elapsedMs * (mover.angularSpeed || 0.0015);
    const halfLen = (mover.length || 140) / 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return {
      type: 'spinner',
      cx: mover.cx,
      cy: mover.cy,
      angle,
      halfLen,
      thickness: mover.thickness || 20,
      angularSpeed: mover.angularSpeed || 0.0015,
      x1: mover.cx - cos * halfLen,
      y1: mover.cy - sin * halfLen,
      x2: mover.cx + cos * halfLen,
      y2: mover.cy + sin * halfLen,
    };
  }

  // Default: 'slider'
  const speed = mover.speed || 0.002;
  const phase = mover.phase || 0;
  const s = Math.sin(elapsedMs * speed + phase);
  const c = Math.cos(elapsedMs * speed + phase);
  const dx = mover.dx || 0;
  const dy = mover.dy || 0;
  return {
    type: 'slider',
    x: mover.x + dx * s,
    y: mover.y + dy * s,
    w: mover.w,
    h: mover.h,
    vx: dx * speed * 1000 * c,
    vy: dy * speed * 1000 * c,
  };
}
