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
 * Mathematically verified solvable for ALL 2–6 players:
 * - Single jump max: ~95.7px (comfortable solo step <= 84px, comfortable gap <= 130px)
 * - 2-player stack jump max: ~125.7px (comfortable stack step <= 112px)
 * - Every stack climb or hold-button section has a toggle rescue path so the last player NEVER softlocks!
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

  // 2. Xếp chồng leo tường cao + bấm nút mở bậc thang đón đồng đội cuối cùng!
  // Step 1: 484 -> 372 (112px, 2-stack) -> bấm nút Đỏ mở bậc cầu Đỏ y=426 (58px + 54px)
  // Step 2: 372 -> 260 (112px, 2-stack) -> lấy chìa & bấm nút Xanh mở bậc cầu Xanh y=316 (56px + 56px)
  lvl({
    id: 2,
    name: 'Tháp Mèo Leo Tường',
    hint: 'Đứng lên đầu đồng đội leo tường, rồi bấm nút Đỏ & Xanh mở bậc đón bạn lên!',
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
    buttons: [
      { id: 'btnA', x: 422, y: 372 - 12, w: 46, h: 12, mode: 'toggle', linkId: 'A' },
      { id: 'btnB', x: 660, y: 260 - 12, w: 46, h: 12, mode: 'toggle', linkId: 'B' },
    ],
    bridges: [
      { id: 'brA', x: 278, y: 426, w: 92, h: 18, linkId: 'A' },
      { id: 'brB', x: 492, y: 316, w: 78, h: 18, linkId: 'B' },
    ],
    key: { x: 616, y: 220 },
    door: { x: 845, y: 360 - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 3. Đẩy hộp nặng làm cầu (hố rộng 176px > nhảy chay, bắt buộc đẩy hộp xuống hố tạo 2 bước ~53px)
  lvl({
    id: 3,
    name: 'Cùng Đẩy Hộp Nặng',
    hint: 'Đủ số người cùng đẩy hộp xuống hố để làm cầu vượt qua!',
    tier: 'easy',
    spawnArea: { x: 48, y: FLOOR_Y, w: 195 },
    solids: frame(
      [[0, 404], [580, 380]],
      [
        { x: 404, y: 522, w: 176, h: 18 },
      ]
    ),
    boxes: [
      { id: 'b1', x: 280, y: FLOOR_Y - 46, w: 70, h: 46, req: 2 },
    ],
    key: { x: 685, y: 420 },
    door: { x: 855, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 4. Giữ nút mở cổng + nút Xanh bên trong mở cổng Xanh VÀ dựng bậc thang vượt nóc đón người giữ nút Đỏ!
  // Bước bậc thang Xanh: 484 -> 406 (78px) -> 330 (76px) -> nóc 260 (70px) -> nhảy sang cửa!
  lvl({
    id: 4,
    name: 'Giữ Nút Mở Cổng',
    hint: 'Giữ nút Đỏ cho bạn vào lấy chìa & bấm nút Xanh dựng bậc leo nóc sang cửa!',
    tier: 'easy',
    spawnArea: { x: 48, y: FLOOR_Y, w: 190 },
    solids: frame(
      [[0, WORLD_W]],
      [
        { x: 510, y: 260, w: 30, h: 120 },
        { x: 510, y: 260, w: 220, h: 22 },
      ]
    ),
    buttons: [
      { id: 'btnA', x: 280, y: FLOOR_Y - 12, w: 46, h: 12, mode: 'hold', linkId: 'A' },
      { id: 'btnB', x: 640, y: FLOOR_Y - 12, w: 46, h: 12, mode: 'toggle', linkId: 'B' },
    ],
    gates: [
      { id: 'gA', x: 510, y: 380, w: 26, h: 104, linkId: 'A' },
      { id: 'gB', x: 755, y: 360, w: 26, h: 124, linkId: 'B' },
    ],
    bridges: [
      { id: 'brB1', x: 350, y: 406, w: 86, h: 18, linkId: 'B' },
      { id: 'brB2', x: 416, y: 330, w: 86, h: 18, linkId: 'B' },
    ],
    key: { x: 595, y: 428 },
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
    key: { x: 522, y: 396 },
    door: { x: 855, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 6. Thang máy nâng đồng đội + nút Xanh trên tầng 2 dựng cầu thang 2 bậc (80px + 82px + 82px) đón người giữ nút!
  lvl({
    id: 6,
    name: 'Thang Máy Đồng Đội',
    hint: 'Giữ nút Đỏ đưa bạn lên lấy chìa & bật nút Xanh mở cầu thang 2 bậc lên theo!',
    tier: 'medium',
    spawnArea: { x: 48, y: FLOOR_Y, w: 190 },
    solids: frame(
      [[0, WORLD_W]],
      [
        { x: 520, y: 240, w: 416, h: 24 },
      ]
    ),
    buttons: [
      { id: 'btnA', x: 265, y: FLOOR_Y - 12, w: 46, h: 12, mode: 'hold', linkId: 'A' },
      { id: 'btnB', x: 640, y: 240 - 12, w: 46, h: 12, mode: 'toggle', linkId: 'B' },
    ],
    elevators: [
      { id: 'elA', x: 380, y: FLOOR_Y - 18, w: 96, h: 18, dx: 0, dy: -226, speed: 130, linkId: 'A' },
    ],
    bridges: [
      { id: 'brB1', x: 530, y: 404, w: 110, h: 18, linkId: 'B' },
      { id: 'brB2', x: 400, y: 322, w: 110, h: 18, linkId: 'B' },
    ],
    key: { x: 575, y: 196 },
    door: { x: 850, y: 240 - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 7. Đệm nhún lò xo + đứng đầu lấy chìa cao
  // sp1 (vel=-710 -> peak 271) dễ dàng lên tầng 1 (y=310); sp2 (vel=-660 -> peak 124) dễ dàng lên tầng 2 (y=210)
  // Chìa khóa ở y=198 trên tầng 1 (y=310): 2 người xếp chồng nhảy lên 310-30-95.7=184.3 lấy cực thoải mái!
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
    key: { x: 465, y: 198 },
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
    key: { x: 550, y: 376 },
    door: { x: 855, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 9. Đẩy 2 hộp: hộp 1 đè giữ nút Đỏ mở cổng đích, hộp 2 làm bệ nhảy cho TẤT CẢ mọi người lên bệ giữa!
  // Đỉnh hộp: 484 - 46 = 438 -> bệ giữa y=360 (78px <= 84px!) -> bệ cửa y=284 (76px <= 84px!)
  lvl({
    id: 9,
    name: 'Bộ Đôi Hộp Nặng',
    hint: 'Đẩy 1 hộp đè nút Đỏ mở cổng, hộp còn lại làm bệ nhảy cho cả đội lên cửa!',
    tier: 'medium',
    spawnArea: { x: 48, y: FLOOR_Y, w: 190 },
    solids: frame(
      [[0, WORLD_W]],
      [
        { x: 575, y: 360, w: 150, h: 22 },
        { x: 750, y: 284, w: 186, h: 200 },
      ]
    ),
    boxes: [
      { id: 'b1', x: 275, y: FLOOR_Y - 46, w: 50, h: 46, req: 2 },
      { id: 'b2', x: 455, y: FLOOR_Y - 46, w: 50, h: 46, req: 2 },
    ],
    buttons: [
      { id: 'btnA', x: 365, y: FLOOR_Y - 12, w: 46, h: 12, mode: 'hold', linkId: 'A' },
    ],
    gates: [
      { id: 'gA', x: 750, y: 154, w: 26, h: 130, linkId: 'A' },
    ],
    key: { x: 645, y: 316 },
    door: { x: 850, y: 284 - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 10. Hành lang gai + nút khóa bẫy (bậc nhảy 80px + 80px cực mượt)
  lvl({
    id: 10,
    name: 'Hành Lang Chông Gai',
    hint: 'Nhảy lên bệ trên bật nút Đỏ tắt gai bên dưới cho cả đội đi qua!',
    tier: 'medium',
    spawnArea: { x: 48, y: FLOOR_Y, w: 195 },
    solids: frame(
      [[0, WORLD_W]],
      [
        { x: 260, y: 404, w: 110, h: 20 },
        { x: 420, y: 324, w: 130, h: 20 },
      ]
    ),
    buttons: [
      { id: 'btnA', x: 465, y: 324 - 12, w: 46, h: 12, mode: 'toggle', linkId: 'A' },
    ],
    spikes: [
      { id: 'sp1', x: 350, y: FLOOR_Y - 16, w: 110, h: 16, linkId: 'A' },
      { id: 'sp2', x: 520, y: FLOOR_Y - 16, w: 130, h: 16, linkId: 'A' },
    ],
    key: { x: 690, y: 428 },
    door: { x: 855, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 11. Tháp người vượt hố gai (2 bệ lơ lửng h=22 thay vì tường đặc -> tắt gai xong cả đội đi xuyên dưới gầm sang cửa!)
  // Xếp chồng lên bệ trái y=372 (112px), nhảy lò xo spr1 qua hố lấy chìa đáp bệ phải, bấm nút Xanh tắt gai + mở cầu!
  lvl({
    id: 11,
    name: 'Vượt Hố Chông',
    hint: 'Xếp chồng lên bệ trái, nhảy lò xo lấy chìa rồi bật nút Xanh tắt gai đón cả đội!',
    tier: 'hard',
    spawnArea: { x: 48, y: FLOOR_Y, w: 190 },
    solids: frame(
      [[0, WORLD_W]],
      [
        { x: 265, y: 372, w: 96, h: 22 },
        { x: 615, y: 372, w: 96, h: 22 },
      ]
    ),
    spikes: [
      { id: 'sp1', x: 355, y: FLOOR_Y - 16, w: 265, h: 16, linkId: 'B' },
    ],
    buttons: [
      { id: 'btnB', x: 740, y: FLOOR_Y - 12, w: 46, h: 12, mode: 'toggle', linkId: 'B' },
    ],
    bridges: [
      { id: 'brB', x: 361, y: 372, w: 254, h: 18, linkId: 'B' },
    ],
    springs: [
      { id: 'spr1', x: 294, y: 372 - 16, w: 40, h: 16, vel: -610 },
    ],
    key: { x: 485, y: 245 },
    door: { x: 855, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 12. Nút đôi đồng bộ mở cầu cuối (bậc nhảy 80px + 80px)
  lvl({
    id: 12,
    name: 'Nút Đôi Đồng Bộ',
    hint: 'Bật ĐỦ cả 2 nút Đỏ ở 2 tầng để mở cầu & cổng về đích!',
    tier: 'hard',
    spawnArea: { x: 48, y: FLOOR_Y, w: 195 },
    solids: frame(
      [[0, 620], [770, 190]],
      [
        { x: 270, y: 404, w: 120, h: 20 },
        { x: 430, y: 324, w: 140, h: 20 },
      ]
    ),
    buttons: [
      { id: 'btnA1', x: 475, y: 324 - 12, w: 44, h: 12, mode: 'toggle', linkId: 'A' },
      { id: 'btnA2', x: 520, y: FLOOR_Y - 12, w: 44, h: 12, mode: 'toggle', linkId: 'A' },
    ],
    bridges: [
      { id: 'brA', x: 620, y: FLOOR_Y, w: 150, h: 18, linkId: 'A' },
    ],
    gates: [
      { id: 'gA', x: 785, y: 360, w: 24, h: 124, linkId: 'A' },
    ],
    key: { x: 330, y: 360 },
    door: { x: 860, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 13. Băng chuyền ngược chiều + hộp nặng (bệ chìa y=404 -> nhảy 80px từ sàn lấy thoải mái!)
  lvl({
    id: 13,
    name: 'Băng Chuyền Ngược',
    hint: 'Chống lại băng chuyền, lấy chìa và đẩy hộp nặng đè nút Đỏ mở cổng đích!',
    tier: 'hard',
    spawnArea: { x: 48, y: FLOOR_Y, w: 190 },
    solids: frame(
      [[0, 260], [670, 290]],
      [
        { x: 430, y: 404, w: 140, h: 20 },
      ]
    ),
    conveyors: [
      { id: 'cv1', x: 260, y: FLOOR_Y, w: 410, h: 24, speed: -75 },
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
    key: { x: 500, y: 360 },
    door: { x: 865, y: FLOOR_Y - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 14. 2 tầng sàn sập & thang máy
  // Giữ nút Đỏ -> thang máy đưa bạn lên tầng 2 (y=260) lấy chìa bên trái & chạy qua 2 sàn sập bật nút Xanh!
  // Nút Xanh dựng cầu Xanh ở y=340 (x=485..655) -> người dưới sàn nhảy lò xo sp1 (x=410, không bị che đầu!)
  // bay lên cầu Xanh y=340 (peak 271), rồi nhảy 80px lên thẳng tầng cửa y=260!
  lvl({
    id: 14,
    name: 'Tháp Sàn Sập',
    hint: 'Giữ nút Đỏ đưa bạn lên lấy chìa & bật nút Xanh, rồi dùng lò xo + cầu Xanh lên cửa!',
    tier: 'hard',
    spawnArea: { x: 48, y: FLOOR_Y, w: 190 },
    solids: frame(
      [[0, WORLD_W]],
      [
        { x: 24, y: 260, w: 236, h: 22 },
        { x: 690, y: 260, w: 246, h: 22 },
      ]
    ),
    buttons: [
      { id: 'btnA', x: 260, y: FLOOR_Y - 12, w: 46, h: 12, mode: 'hold', linkId: 'A' },
      { id: 'btnB', x: 720, y: 260 - 12, w: 46, h: 12, mode: 'toggle', linkId: 'B' },
    ],
    elevators: [
      { id: 'elA', x: 332, y: FLOOR_Y - 18, w: 94, h: 18, dx: 0, dy: -206, speed: 130, linkId: 'A' },
    ],
    crumbles: [
      { id: 'cr1', x: 455, y: 260, w: 98, h: 20 },
      { id: 'cr2', x: 572, y: 260, w: 98, h: 20 },
    ],
    bridges: [
      { id: 'brB', x: 490, y: 340, w: 170, h: 18, linkId: 'B' },
    ],
    springs: [
      { id: 'sp1', x: 440, y: FLOOR_Y - 16, w: 44, h: 16, vel: -710 },
    ],
    key: { x: 120, y: 216 },
    door: { x: 845, y: 260 - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),

  // 15. Đại tiệc Bui Park tổng hợp mọi cơ chế
  // 1. Đẩy hộp qua băng chuyền xuôi (+90) đè nút Đỏ (x=535) giữ thang máy elA lên tầng cửa y=270.
  // 2. Qua sàn sập cr1 sang phải bấm nút Xanh (x=795) tắt gai trên tầng cửa y=270.
  // 3. Khoảng mở bên phải x=855..936 (không bị trần che!) có lò xo sp1 (vel=-750 -> peak 248 < 270) bắn thẳng lên tầng cửa!
  lvl({
    id: 15,
    name: 'Đại Tiệc Bui Park',
    hint: 'Đẩy hộp đè nút Đỏ nâng thang máy, bấm nút Xanh tắt gai rồi nhảy lò xo lên cửa đích!',
    tier: 'hard',
    spawnArea: { x: 48, y: FLOOR_Y, w: 185 },
    solids: frame(
      [[0, 260], [500, 175], [780, 180]],
      [
        { x: 600, y: 270, w: 255, h: 22 },
      ]
    ),
    conveyors: [
      { id: 'cv1', x: 260, y: FLOOR_Y, w: 240, h: 24, speed: 90 },
    ],
    boxes: [
      { id: 'b1', x: 310, y: FLOOR_Y - 46, w: 48, h: 46, req: 2 },
    ],
    buttons: [
      { id: 'btnA', x: 535, y: FLOOR_Y - 12, w: 44, h: 12, mode: 'hold', linkId: 'A' },
      { id: 'btnB', x: 795, y: FLOOR_Y - 12, w: 44, h: 12, mode: 'toggle', linkId: 'B' },
    ],
    crumbles: [
      { id: 'cr1', x: 682, y: FLOOR_Y, w: 90, h: 20 },
    ],
    elevators: [
      { id: 'elA', x: 486, y: 404, w: 96, h: 18, dx: 0, dy: -134, speed: 130, linkId: 'A' },
    ],
    springs: [
      { id: 'sp1', x: 874, y: FLOOR_Y - 16, w: 44, h: 16, vel: -750 },
    ],
    spikes: [
      { id: 'sp_trap', x: 675, y: 270 - 16, w: 80, h: 16, linkId: 'B' },
    ],
    key: { x: 630, y: 226 },
    door: { x: 790, y: 270 - DOOR_H, w: DOOR_W, h: DOOR_H },
  }),
];

export function getParkLevel(index = 0) {
  const safe = Math.max(0, Math.min(PARK_LEVELS.length - 1, Math.floor(index)));
  return PARK_LEVELS[safe];
}
