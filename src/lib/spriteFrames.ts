/**
 * Geometri 26 frame maskot pada sprite sheet `image_to_motion.png`.
 *
 * Sumber gambar: `artifacts/karakter_motion.jpg` (2700×1472), dipotong mengikuti
 * garis putus-putus putih di sekeliling tiap karakter lalu diperkecil ke
 * 1408×768 dengan latar transparan. Sheet 1408×768 ini BUKAN grid rata 7×4:
 * tiap karakter punya jarak sendiri dan ada sel kosong di sudut, jadi memotong
 * dengan 7 kolom sama besar membuat gambar terpotong dan menampilkan potongan
 * tetangga.
 *
 * Kotak tiap karakter diukur dari piksel (bounding box karakter + padding 4 px), lalu
 * diubah menjadi `background-size`/`background-position` per frame: jendela
 * potong persegi sebesar sisi terpanjang frame, diskalakan seragam supaya
 * proporsi gambar tidak melar dan tepi frame lain tidak ikut tampil.
 *
 * Dipakai oleh MotionSprite (CSS background) dan motionIcon (kanvas ikon push).
 */

export const SHEET_URL = '/image_to_motion.png';
export const SHEET = { width: 1408, height: 768 } as const;

export type FrameRect = {
  id: number;
  row: number;
  col: number;
  /** Kotak karakter di dalam sheet (piksel). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** background-size (`%`) dan background-position (`%`) untuk frame ini. */
  bgX: number;
  bgY: number;
  posX: number;
  posY: number;
};

export const FRAMES: FrameRect[] = [
  { id: 1, row: 0, col: 1, x: 252, y: 29, w: 157, h: 175, bgX: 804.57, bgY: 438.86, posX: 19.708, posY: 4.890 },
  { id: 2, row: 0, col: 2, x: 450, y: 36, w: 128, h: 162, bgX: 869.14, bgY: 474.07, posX: 34.751, posY: 5.941 },
  { id: 3, row: 0, col: 3, x: 653, y: 30, w: 112, h: 174, bgX: 809.20, bgY: 441.38, posX: 50.405, posY: 5.051 },
  { id: 4, row: 0, col: 4, x: 824, y: 29, w: 150, h: 167, bgX: 843.11, bgY: 459.88, posX: 65.713, posY: 4.825 },
  { id: 5, row: 0, col: 5, x: 1026, y: 29, w: 113, h: 175, bgX: 804.57, bgY: 438.86, posX: 80.697, posY: 4.890 },
  { id: 6, row: 1, col: 0, x: 98, y: 212, w: 118, h: 175, bgX: 804.57, bgY: 438.86, posX: 5.637, posY: 35.750 },
  { id: 7, row: 1, col: 1, x: 289, y: 210, w: 117, h: 176, bgX: 800.00, bgY: 436.36, posX: 21.063, posY: 35.473 },
  { id: 8, row: 1, col: 2, x: 432, y: 210, w: 182, h: 179, bgX: 773.63, bgY: 421.98, posX: 35.237, posY: 35.580 },
  { id: 9, row: 1, col: 3, x: 648, y: 215, w: 114, h: 165, bgX: 853.33, bgY: 465.45, posX: 50.080, posY: 35.655 },
  { id: 10, row: 1, col: 4, x: 833, y: 210, w: 113, h: 174, bgX: 809.20, bgY: 441.38, posX: 65.032, posY: 35.354 },
  { id: 11, row: 1, col: 5, x: 1020, y: 210, w: 111, h: 176, bgX: 800.00, bgY: 436.36, posX: 80.154, posY: 35.473 },
  { id: 12, row: 1, col: 6, x: 1193, y: 212, w: 112, h: 174, bgX: 809.20, bgY: 441.38, posX: 94.165, posY: 35.690 },
  { id: 13, row: 2, col: 0, x: 100, y: 387, w: 127, h: 173, bgX: 813.87, bgY: 443.93, posX: 6.235, posY: 65.042 },
  { id: 14, row: 2, col: 1, x: 290, y: 388, w: 111, h: 172, bgX: 818.60, bgY: 446.51, posX: 20.995, posY: 65.101 },
  { id: 15, row: 2, col: 2, x: 471, y: 387, w: 112, h: 173, bgX: 813.87, bgY: 443.93, posX: 35.668, posY: 65.042 },
  { id: 16, row: 2, col: 3, x: 653, y: 388, w: 141, h: 172, bgX: 818.60, bgY: 446.51, posX: 51.578, posY: 65.101 },
  { id: 17, row: 2, col: 4, x: 792, y: 389, w: 182, h: 165, bgX: 773.63, bgY: 421.98, posX: 64.600, posY: 64.932 },
  { id: 18, row: 2, col: 5, x: 1012, y: 388, w: 116, h: 173, bgX: 813.87, bgY: 443.93, posX: 79.636, posY: 65.210 },
  { id: 19, row: 2, col: 6, x: 1194, y: 388, w: 111, h: 173, bgX: 813.87, bgY: 443.93, posX: 94.170, posY: 65.210 },
  { id: 20, row: 3, col: 0, x: 104, y: 563, w: 112, h: 176, bgX: 800.00, bgY: 436.36, posX: 5.844, posY: 95.101 },
  { id: 21, row: 3, col: 1, x: 288, y: 564, w: 112, h: 175, bgX: 804.57, bgY: 438.86, posX: 20.803, posY: 95.110 },
  { id: 22, row: 3, col: 2, x: 469, y: 564, w: 111, h: 175, bgX: 804.57, bgY: 438.86, posX: 35.442, posY: 95.110 },
  { id: 23, row: 3, col: 3, x: 626, y: 564, w: 146, h: 175, bgX: 804.57, bgY: 438.86, posX: 49.594, posY: 95.110 },
  { id: 24, row: 3, col: 4, x: 833, y: 563, w: 110, h: 176, bgX: 800.00, bgY: 436.36, posX: 64.935, posY: 95.101 },
  { id: 25, row: 3, col: 5, x: 1016, y: 563, w: 110, h: 173, bgX: 813.87, bgY: 443.93, posX: 79.717, posY: 94.622 },
  { id: 26, row: 3, col: 6, x: 1190, y: 586, w: 124, h: 151, bgX: 932.45, bgY: 508.61, posX: 93.596, posY: 94.976 },
];

/** id frame untuk tiap sel grid 7×4 (0 = sel kosong di sheet). */
export const FRAME_BY_GRID: number[] = (() => {
  const map = new Array(28).fill(0);
  FRAMES.forEach((frame) => {
    map[frame.row * 7 + frame.col] = frame.id;
  });
  return map;
})();

export function frameById(id: number): FrameRect {
  return FRAMES.find((frame) => frame.id === id) ?? FRAMES[0];
}

export type MotionName = 'idle' | 'happy' | 'due' | 'alert' | 'overdue';

/**
 * Tiap motion memakai karakter yang berbeda supaya animasinya tidak terlihat
 * sama: tenang, gembira, mengingatkan, panik, dan kecewa.
 */
export const MOTIONS: Record<MotionName, number[]> = {
  idle: [19, 24, 25, 18],
  happy: [10, 11, 5, 6],
  due: [3, 14, 15, 3],
  alert: [13, 4, 17, 23],
  overdue: [16, 26, 1, 9],
};

/** Frame pertama tiap motion: dipakai untuk ikon notifikasi push. */
export const MOTION_ICON_FRAME: Record<MotionName, number> = {
  idle: 19,
  happy: 10,
  due: 3,
  alert: 13,
  overdue: 16,
};
