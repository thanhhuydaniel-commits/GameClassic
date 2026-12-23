export const GRID_SIZE = 10;
export const TOTAL_SHIP_CELLS = 17;

export const COL_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
export const ROW_LABELS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];

export const ORIENTATIONS = {
  H: 'H',
  V: 'V',
};

export const CELL_STATE = {
  EMPTY: 'empty',
  MISS: 'miss',
  HIT: 'hit',
  SUNK: 'sunk',
};

export const BOT_DIFFICULTIES = {
  easy: { id: 'easy', label: 'Dễ' },
  medium: { id: 'medium', label: 'Trung bình' },
  hard: { id: 'hard', label: 'Khó' },
};

export const FLEET_SHIPS = [
  { id: 'carrier', name: 'Tàu Sân Bay', size: 5, short: 'Sân Bay', color: '#2563eb' },
  { id: 'battleship', name: 'Thiết Giáp Hạm', size: 4, short: 'Thiết Giáp', color: '#0f766e' },
  { id: 'cruiser', name: 'Tuần Dương Hạm', size: 3, short: 'Tuần Dương', color: '#7c3aed' },
  { id: 'submarine', name: 'Tàu Ngầm', size: 3, short: 'Tàu Ngầm', color: '#0284c7' },
  { id: 'destroyer', name: 'Khu Trục Hạm', size: 2, short: 'Khu Trục', color: '#ea580c' },
];

export const SHIP_BY_ID = Object.fromEntries(FLEET_SHIPS.map((ship) => [ship.id, ship]));

export function coordToLabel(r, c) {
  if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) {
    return '';
  }
  return `${COL_LABELS[c]}${ROW_LABELS[r]}`;
}
