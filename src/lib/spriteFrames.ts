/**
 * Geometri 26 frame maskot pada sprite sheet `image_to_motion.png`.
 *
 * Sheet 1408×768 ini BUKAN grid rata 7×4: tiap karakter punya jarak sendiri
 * (pitch 172–201 px) dan ada sel kosong di sudut, jadi memotong dengan 7 kolom
 * sama besar membuat gambar terpotong dan menampilkan potongan tetangga.
 *
 * Kotak tiap karakter diukur dari piksel (bounding box + padding 8 px), lalu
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
  { id: 1, row: 0, col: 1, x: 269, y: 23, w: 136, h: 187, bgX: 752.94, bgY: 410.70, posX: 19.943, posY: 3.959 },
  { id: 2, row: 0, col: 2, x: 456, y: 30, w: 127, h: 176, bgX: 800.00, bgY: 436.36, posX: 35.024, posY: 5.068 },
  { id: 3, row: 0, col: 3, x: 647, y: 24, w: 123, h: 185, bgX: 761.08, bgY: 415.14, posX: 50.368, posY: 4.117 },
  { id: 4, row: 0, col: 4, x: 830, y: 23, w: 142, h: 186, bgX: 756.99, bgY: 412.90, posX: 66.121, posY: 3.952 },
  { id: 5, row: 0, col: 5, x: 1022, y: 23, w: 122, h: 186, bgX: 756.99, bgY: 412.90, posX: 81.015, posY: 3.952 },
  { id: 6, row: 1, col: 0, x: 95, y: 206, w: 126, h: 181, bgX: 777.90, bgY: 424.31, posX: 5.501, posY: 35.094 },
  { id: 7, row: 1, col: 1, x: 284, y: 206, w: 122, h: 183, bgX: 769.40, bgY: 419.67, posX: 20.694, posY: 35.214 },
  { id: 8, row: 1, col: 2, x: 431, y: 208, w: 179, h: 179, bgX: 786.59, bgY: 429.05, posX: 35.069, posY: 35.314 },
  { id: 9, row: 1, col: 3, x: 648, y: 209, w: 119, h: 178, bgX: 791.01, bgY: 431.46, posX: 50.285, posY: 35.424 },
  { id: 10, row: 1, col: 4, x: 829, y: 206, w: 123, h: 183, bgX: 769.40, bgY: 419.67, posX: 65.224, posY: 35.214 },
  { id: 11, row: 1, col: 5, x: 1015, y: 206, w: 122, h: 183, bgX: 769.40, bgY: 419.67, posX: 80.367, posY: 35.214 },
  { id: 12, row: 1, col: 6, x: 1188, y: 206, w: 122, h: 183, bgX: 769.40, bgY: 419.67, posX: 94.490, posY: 35.214 },
  { id: 13, row: 2, col: 0, x: 95, y: 380, w: 130, h: 185, bgX: 761.08, bgY: 415.14, posX: 5.519, posY: 65.180 },
  { id: 14, row: 2, col: 1, x: 285, y: 382, w: 121, h: 183, bgX: 769.40, bgY: 419.67, posX: 20.735, posY: 65.299 },
  { id: 15, row: 2, col: 2, x: 466, y: 382, w: 122, h: 184, bgX: 765.22, bgY: 417.39, posX: 35.539, posY: 65.411 },
  { id: 16, row: 2, col: 3, x: 648, y: 382, w: 121, h: 184, bgX: 765.22, bgY: 417.39, posX: 50.368, posY: 65.411 },
  { id: 17, row: 2, col: 4, x: 776, y: 384, w: 213, h: 181, bgX: 661.03, bgY: 360.56, posX: 64.937, posY: 66.306 },
  { id: 18, row: 2, col: 5, x: 1012, y: 382, w: 121, h: 184, bgX: 765.22, bgY: 417.39, posX: 80.106, posY: 65.411 },
  { id: 19, row: 2, col: 6, x: 1189, y: 382, w: 121, h: 184, bgX: 765.22, bgY: 417.39, posX: 94.567, posY: 65.411 },
  { id: 20, row: 3, col: 0, x: 102, y: 557, w: 119, h: 187, bgX: 752.94, bgY: 410.70, posX: 5.569, posY: 95.869 },
  { id: 21, row: 3, col: 1, x: 284, y: 558, w: 120, h: 186, bgX: 756.99, bgY: 412.90, posX: 20.540, posY: 95.876 },
  { id: 22, row: 3, col: 2, x: 465, y: 558, w: 120, h: 186, bgX: 756.99, bgY: 412.90, posX: 35.352, posY: 95.876 },
  { id: 23, row: 3, col: 3, x: 626, y: 559, w: 151, h: 184, bgX: 765.22, bgY: 417.39, posX: 49.796, posY: 95.719 },
  { id: 24, row: 3, col: 4, x: 829, y: 557, w: 119, h: 186, bgX: 756.99, bgY: 412.90, posX: 65.098, posY: 95.704 },
  { id: 25, row: 3, col: 5, x: 1011, y: 557, w: 120, h: 187, bgX: 752.94, bgY: 410.70, posX: 80.057, posY: 95.869 },
  { id: 26, row: 3, col: 6, x: 1186, y: 581, w: 135, h: 163, bgX: 863.80, bgY: 471.17, posX: 94.137, posY: 96.033 },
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
