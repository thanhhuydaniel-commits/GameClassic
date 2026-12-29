export function generateRoomCode() {
  return String(1000 + Math.floor(Math.random() * 9000));
}

// Keep existing alphanumeric rooms and invite links joinable.
export function normalizeRoomCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}
