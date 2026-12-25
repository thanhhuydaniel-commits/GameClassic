import { WORLD_W, WORLD_H } from './parkConstants.js';

const FLOOR_Y = 484;
const FLOOR_H = WORLD_H - FLOOR_Y;
const WALL_T = 24;
const DOOR_W = 42;
const DOOR_H = 56;

// Reusable outer frame (ceiling + left wall + right wall)
function frame(floorSegments, extraSolids = []) {
  return [
    { x: 0, y: 0, w: WORLD_W, h: WALL_T },
    { x: 0, y: 0, w: WALL_T, h: WORLD_H },
    { x: WORLD_W - WALL_T, y: 0, w: WALL_T, h: WORLD_H },
    ...floorSegments.map(([x, w]) => ({ x, y: FLOOR_Y, w, h: FLOOR_H })),
    ...extraSolids,
  ];
}

function lvl(def) {
  return {
    boxes: [],
    buttons: [],
    gates: [],
    bridges: [],
    elevators: [],
    springs: [],
    crumbles: [],
    spikes: [],
    conveyors: [],
    ...def,
  };
}

/**
 * 15 handcrafted Pico Park-style co-op puzzle levels (960x540).
 * Verified solvable for 2–6 players (single jump ~95px, 2-player stack jump ~125px, spring ~200px).
 */
export const PARK_LEVELS = [
  // 1. Lấy chìa & vào cửa chung
  lvl({
    id: 1,
    name: 'Mở Cửa Chung',
    hint: 'Nhặt chìa khóa vàng rồi cả đội cùng đi vào cửa!',
    tier: 'easy',
    spawnArea: { x: 48, y: FLOOR_Y, w: 200 },
    solids: frame(
      [[0, WORLD_W]],
      [
        { x: 340, y: 416, w: 120, h: 20 },
        { x: 520, y: 356, w: 130, h: 20 },
      ]
    ),
    key: { x: 585, y: 316 },
    door: { x: 855, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 2. Xếp chồng leo tường cao (step 112px > single jump 95px, easily cleared with 2-player stack!)
  lvl({
    id: 2,
    name: 'Tháp Mèo Leo Tường',
    hint: 'Đứng lên đầu đồng đội để nhảy qua bức tường cao!',
    tier: 'easy',
    spawnArea: { x: 48, y: FLOOR_Y, w: 200 },
    solids: frame(
      [[0, WORLD_W]],
      [
        { x: 370, y: 372, w: 150, h: 112 },
        { x: 570, y: 260, w: 160, h: 224 },
        { x: 730, y: 360, w: 206, h: 124 },
      ]
    ),
    key: { x: 648, y: 220 },
    door: { x: 845, y: 360 - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 3. Đẩy hộp nặng làm cầu
  lvl({
    id: 3,
    name: 'Cùng Đẩy Hộp Nặng',
    hint: 'Đủ số người cùng đẩy hộp xuống hố để làm cầu vượt qua!',
    tier: 'easy',
    spawnArea: { x: 48, y: FLOOR_Y, w: 195 },
    solids: frame(
      [[0, 440], [565, 395]],
      [
        { x: 440, y: 522, w: 125, h: 18 }, // Pit bottom catcher so box forms a flush bridge
      ]
    ),
    boxes: [
      { id: 'b1', x: 300, y: FLOOR_Y - 46, w: 60, h: 46, req: 2 },
    ],
    key: { x: 680, y: 420 },
    door: { x: 855, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 4. Giữ nút mở cửa + quay lại đón
  lvl({
    id: 4,
    name: 'Giữ Nút Mở Cổng',
    hint: 'Một người đứng giữ nút Đỏ mở cổng để bạn lấy chìa, rồi mở nút Xanh!',
    tier: 'easy',
    spawnArea: { x: 48, y: FLOOR_Y, w: 200 },
    solids: frame(
      [[0, WORLD_W]],
      [
        { x: 510, y: 260, w: 30, h: 120 },
        { x: 510, y: 260, w: 220, h: 22 },
      ]
    ),
    buttons: [
      { id: 'btnA', x: 320, y: FLOOR_Y - 12, w: 46, h: 12, mode: 'hold', linkId: 'A' },
      { id: 'btnB', x: 640, y: FLOOR_Y - 12, w: 46, h: 12, mode: 'toggle', linkId: 'B' },
    ],
    gates: [
      { id: 'gA', x: 510, y: 380, w: 26, h: 104, linkId: 'A' },
      { id: 'gB', x: 760, y: 360, w: 26, h: 124, linkId: 'B' },
    ],
    key: { x: 600, y: 428 },
    door: { x: 855, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 5. Cầu bật/tắt theo nhịp
  lvl({
    id: 5,
    name: 'Cây Cầu Nhịp Điệu',
    hint: 'Bấm nút Đỏ & Xanh lần lượt để dựng cầu qua 2 hố sâu!',
    tier: 'medium',
    spawnArea: { x: 48, y: FLOOR_Y, w: 190 },
    solids: frame(
      [[0, 310], [450, 150], [740, 220]]
    ),
    buttons: [
      { id: 'btnA', x: 250, y: FLOOR_Y - 12, w: 44, h: 12, mode: 'toggle', linkId: 'A' },
      { id: 'btnB', x: 500, y: FLOOR_Y - 12, w: 44, h: 12, mode: 'toggle', linkId: 'B' },
    ],
    bridges: [
      { id: 'brA', x: 310, y: FLOOR_Y, w: 140, h: 18, linkId: 'A' },
      { id: 'brB', x: 600, y: FLOOR_Y, w: 140, h: 18, linkId: 'B' },
    ],
    key: { x: 522, y: 390 },
    door: { x: 855, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 6. Thang máy bấm nút nâng đồng đội
  lvl({
    id: 6,
    name: 'Thang Máy Đồng Đội',
    hint: 'Giữ nút Đỏ để thang máy đưa đồng đội lên lấy chìa & bật nút Xanh!',
    tier: 'medium',
    spawnArea: { x: 48, y: FLOOR_Y, w: 195 },
    solids: frame(
      [[0, WORLD_W]],
      [
        { x: 500, y: 240, w: 436, h: 24 },
      ]
    ),
    buttons: [
      { id: 'btnA', x: 280, y: FLOOR_Y - 12, w: 46, h: 12, mode: 'hold', linkId: 'A' },
      { id: 'btnB', x: 620, y: 240 - 12, w: 46, h: 12, mode: 'toggle', linkId: 'B' },
    ],
    elevators: [
      { id: 'elA', x: 380, y: FLOOR_Y - 18, w: 96, h: 18, dx: 0, dy: -226, speed: 125, linkId: 'A' },
    ],
    bridges: [
      { id: 'brB', x: 380, y: 350, w: 120, h: 18, linkId: 'B' },
    ],
    key: { x: 560, y: 196 },
    door: { x: 850, y: 240 - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 7. Đệm nhún lò xo + đứng đầu lấy chìa cao
  lvl({
    id: 7,
    name: 'Lò Xo Siêu Bật',
    hint: 'Nhảy lên đệm lò xo để bay lên tầng cao, xếp chồng lấy chìa khóa!',
    tier: 'medium',
    spawnArea: { x: 48, y: FLOOR_Y, w: 195 },
    solids: frame(
      [[0, WORLD_W]],
      [
        { x: 370, y: 310, w: 220, h: 22 },
        { x: 660, y: 210, w: 276, h: 22 },
      ]
    ),
    springs: [
      { id: 'sp1', x: 295, y: FLOOR_Y - 16, w: 44, h: 16, vel: -710 },
      { id: 'sp2', x: 530, y: 310 - 16, w: 44, h: 16, vel: -660 },
    ],
    key: { x: 475, y: 185 }, // Reachable by stacking on platform y=310 (310 - 30 - 95 = 185!)
    door: { x: 845, y: 210 - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 8. Sàn sập nối đuôi tốc độ
  lvl({
    id: 8,
    name: 'Cây Cầu Sàn Sập',
    hint: 'Sàn nâu sẽ sập sau 0.65 giây — chạy nhanh qua và chờ sàn hồi lại!',
    tier: 'medium',
    spawnArea: { x: 48, y: FLOOR_Y, w: 190 },
    solids: frame(
      [[0, 250], [740, 220]]
    ),
    crumbles: [
      { id: 'cr1', x: 275, y: FLOOR_Y, w: 92, h: 20 },
      { id: 'cr2', x: 390, y: 454, w: 92, h: 20 },
      { id: 'cr3', x: 505, y: 424, w: 92, h: 20 },
      { id: 'cr4', x: 620, y: 454, w: 92, h: 20 },
    ],
    key: { x: 550, y: 375 },
    door: { x: 855, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 9. Đẩy 2 hộp (1 đè nút, 1 làm bệ nhảy)
  lvl({
    id: 9,
    name: 'Bộ Đôi Hộp Nặng',
    hint: 'Đẩy 1 hộp đè nút Đỏ mở cổng, hộp còn lại làm bệ nhảy lên lấy chìa!',
    tier: 'medium',
    spawnArea: { x: 48, y: FLOOR_Y, w: 195 },
    solids: frame(
      [[0, WORLD_W]],
      [
        { x: 575, y: 330, w: 150, h: 22 },
        { x: 750, y: 250, w: 186, h: 234 },
      ]
    ),
    boxes: [
      { id: 'b1', x: 280, y: FLOOR_Y - 46, w: 50, h: 46, req: 2 },
      { id: 'b2', x: 450, y: FLOOR_Y - 46, w: 50, h: 46, req: 2 },
    ],
    buttons: [
      { id: 'btnA', x: 370, y: FLOOR_Y - 12, w: 46, h: 12, mode: 'hold', linkId: 'A' },
    ],
    gates: [
      { id: 'gA', x: 750, y: 120, w: 26, h: 130, linkId: 'A' },
    ],
    key: { x: 645, y: 285 },
    door: { x: 850, y: 250 - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 10. Hành lang gai + nút khóa bẫy
  lvl({
    id: 10,
    name: 'Hành Lang Chông Gai',
    hint: 'Nhảy lên bệ trên bật nút Đỏ tắt gai bên dưới cho cả đội đi qua!',
    tier: 'medium',
    spawnArea: { x: 48, y: FLOOR_Y, w: 195 },
    solids: frame(
      [[0, WORLD_W]],
      [
        { x: 260, y: 396, w: 110, h: 20 },
        { x: 420, y: 316, w: 130, h: 20 },
      ]
    ),
    buttons: [
      { id: 'btnA', x: 465, y: 316 - 12, w: 46, h: 12, mode: 'toggle', linkId: 'A' },
    ],
    spikes: [
      { id: 'sp1', x: 350, y: FLOOR_Y - 16, w: 110, h: 16, linkId: 'A' },
      { id: 'sp2', x: 520, y: FLOOR_Y - 16, w: 130, h: 16, linkId: 'A' },
    ],
    key: { x: 690, y: 428 },
    door: { x: 855, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 11. Tháp người vượt hố gai
  lvl({
    id: 11,
    name: 'Vượt Hố Chông',
    hint: 'Xếp chồng lên bệ cao, vượt hố gai và mở cầu Xanh đón đồng đội!',
    tier: 'hard',
    spawnArea: { x: 48, y: FLOOR_Y, w: 195 },
    solids: frame(
      [[0, WORLD_W]],
      [
        { x: 265, y: 372, w: 90, h: 112 },
        { x: 615, y: 372, w: 90, h: 112 },
      ]
    ),
    spikes: [
      { id: 'sp1', x: 355, y: FLOOR_Y - 16, w: 260, h: 16, linkId: 'B' },
    ],
    buttons: [
      { id: 'btnB', x: 740, y: FLOOR_Y - 12, w: 46, h: 12, mode: 'toggle', linkId: 'B' },
    ],
    bridges: [
      { id: 'brB', x: 355, y: 372, w: 260, h: 18, linkId: 'B' },
    ],
    springs: [
      { id: 'spr1', x: 290, y: 372 - 16, w: 40, h: 16, vel: -610 },
    ],
    key: { x: 485, y: 245 },
    door: { x: 855, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 12. Nút đôi đồng bộ mở cầu cuối
  lvl({
    id: 12,
    name: 'Nút Đôi Đồng Bộ',
    hint: 'Bật ĐỦ cả 2 nút Đỏ ở 2 tầng để mở cầu & cổng về đích!',
    tier: 'hard',
    spawnArea: { x: 48, y: FLOOR_Y, w: 195 },
    solids: frame(
      [[0, 620], [770, 190]],
      [
        { x: 270, y: 392, w: 120, h: 20 },
        { x: 430, y: 312, w: 140, h: 20 },
      ]
    ),
    buttons: [
      { id: 'btnA1', x: 475, y: 312 - 12, w: 44, h: 12, mode: 'toggle', linkId: 'A' },
      { id: 'btnA2', x: 520, y: FLOOR_Y - 12, w: 44, h: 12, mode: 'toggle', linkId: 'A' },
    ],
    bridges: [
      { id: 'brA', x: 620, y: FLOOR_Y, w: 150, h: 18, linkId: 'A' },
    ],
    gates: [
      { id: 'gA', x: 785, y: 360, w: 24, h: 124, linkId: 'A' },
    ],
    key: { x: 330, y: 348 },
    door: { x: 860, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 13. Băng chuyền ngược chiều + hộp nặng
  lvl({
    id: 13,
    name: 'Băng Chuyền Ngược',
    hint: 'Chống lại băng chuyền, đẩy hộp nặng đè nút mở cửa đích!',
    tier: 'hard',
    spawnArea: { x: 48, y: FLOOR_Y, w: 190 },
    solids: frame(
      [[0, 260], [670, 290]],
      [
        { x: 430, y: 350, w: 140, h: 20 },
      ]
    ),
    conveyors: [
      { id: 'cv1', x: 260, y: FLOOR_Y, w: 410, h: 24, speed: -95 },
    ],
    boxes: [
      { id: 'b1', x: 340, y: FLOOR_Y - 46, w: 50, h: 46, req: 2 },
    ],
    buttons: [
      { id: 'btnA', x: 700, y: FLOOR_Y - 12, w: 46, h: 12, mode: 'hold', linkId: 'A' },
    ],
    gates: [
      { id: 'gA', x: 790, y: 360, w: 24, h: 124, linkId: 'A' },
    ],
    key: { x: 500, y: 306 },
    door: { x: 865, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 14. 2 tầng sàn sập & thang máy
  lvl({
    id: 14,
    name: 'Tháp Sàn Sập',
    hint: 'Bấm thang máy lên tầng 2 rồi chạy qua chuỗi sàn sập lấy chìa!',
    tier: 'hard',
    spawnArea: { x: 48, y: FLOOR_Y, w: 195 },
    solids: frame(
      [[0, WORLD_W]],
      [
        { x: 24, y: 260, w: 210, h: 22 },
        { x: 690, y: 260, w: 246, h: 22 },
      ]
    ),
    buttons: [
      { id: 'btnA', x: 265, y: FLOOR_Y - 12, w: 46, h: 12, mode: 'hold', linkId: 'A' },
      { id: 'btnB', x: 720, y: 260 - 12, w: 46, h: 12, mode: 'toggle', linkId: 'B' },
    ],
    elevators: [
      { id: 'elA', x: 340, y: FLOOR_Y - 18, w: 94, h: 18, dx: 0, dy: -206, speed: 130, linkId: 'A' },
    ],
    crumbles: [
      { id: 'cr1', x: 455, y: 260, w: 98, h: 20 },
      { id: 'cr2', x: 572, y: 260, w: 98, h: 20 },
    ],
    bridges: [
      { id: 'brB', x: 455, y: 370, w: 215, h: 18, linkId: 'B' },
    ],
    springs: [
      { id: 'sp1', x: 610, y: FLOOR_Y - 16, w: 44, h: 16, vel: -710 },
    ],
    key: { x: 110, y: 216 },
    door: { x: 845, y: 260 - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 15. Đại tiệc Bui Park tổng hợp mọi cơ chế
  lvl({
    id: 15,
    name: 'Đại Tiệc Bui Park',
    hint: 'Phối hợp đẩy hộp, lò xo, băng chuyền & thang máy để về đích cuối cùng!',
    tier: 'hard',
    spawnArea: { x: 48, y: FLOOR_Y, w: 185 },
    solids: frame(
      [[0, 260], [500, 175], [780, 180]],
      [
        { x: 640, y: 240, w: 296, h: 22 },
      ]
    ),
    conveyors: [
      { id: 'cv1', x: 260, y: FLOOR_Y, w: 240, h: 24, speed: 90 },
    ],
    boxes: [
      { id: 'b1', x: 310, y: FLOOR_Y - 46, w: 48, h: 46, req: 2 },
    ],
    buttons: [
      { id: 'btnA', x: 530, y: FLOOR_Y - 12, w: 44, h: 12, mode: 'hold', linkId: 'A' },
      { id: 'btnB', x: 800, y: FLOOR_Y - 12, w: 44, h: 12, mode: 'toggle', linkId: 'B' },
    ],
    crumbles: [
      { id: 'cr1', x: 682, y: FLOOR_Y, w: 90, h: 20 },
    ],
    elevators: [
      { id: 'elA', x: 520, y: 400, w: 96, h: 18, dx: 0, dy: -145, speed: 125, linkId: 'A' },
    ],
    springs: [
      { id: 'sp1', x: 875, y: FLOOR_Y - 16, w: 44, h: 16, vel: -725 },
    ],
    spikes: [
      { id: 'sp_trap', x: 680, y: 240 - 16, w: 85, h: 16, linkId: 'B' },
    ],
    key: { x: 660, y: 196 },
    door: { x: 855, y: 240 - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),
];

export function getParkLevel(index = 0) {
  const safe = Math.max(0, Math.min(PARK_LEVELS.length - 1, Math.floor(index)));
  return PARK_LEVELS[safe];
}
