"""
Potong 26 karakter dari artifacts/karakter_motion.jpg mengikuti garis putus-putus
putih di sekeliling tiap karakter.

Langkah:
1. Deteksi piksel garis putus-putus (putih terang, hampir tanpa warna).
2. Tebalkan garis secukupnya supaya celah antar potongan garis tertutup.
3. Banjiri latar dari tepi gambar sampai mengenai garis yang sudah tertutup;
   semua yang tidak tercapai berarti di dalam garis potong (karakter).
4. Kecilkan lagi siluet sebesar penebalan garis supaya garis putihnya ikut buang,
   lalu beri tepi halus (anti-alias).
5. Simpan sheet transparan 1408x768 (public/image_to_motion.png) dan potongan
   tiap frame di artifacts/karakter-potong/.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "artifacts" / "karakter_motion.jpg"
OUT_SHEET = ROOT / "public" / "image_to_motion.png"
OUT_ROOT = ROOT / "image_to_motion.png"
OUT_FRAMES = ROOT / "artifacts" / "karakter-potong"
SHEET_W, SHEET_H = 1408, 768

# Tebalkan garis putus-putus (radius px) supaya celahnya tertutup.
DILATE_RADIUS = 16
ERODE_RADIUS = DILATE_RADIUS + 2


def dilate(mask: np.ndarray, radius: int) -> np.ndarray:
    img = Image.fromarray((mask * 255).astype(np.uint8))
    return np.asarray(img.filter(ImageFilter.MaxFilter(radius * 2 + 1))) > 127


def erode(mask: np.ndarray, radius: int) -> np.ndarray:
    img = Image.fromarray((mask * 255).astype(np.uint8))
    return np.asarray(img.filter(ImageFilter.MinFilter(radius * 2 + 1))) > 127


def remove_small_components(mask: np.ndarray, min_pixels: int) -> np.ndarray:
    """Buang bintik/remah kecil sisa garis putus-putus di luar karakter."""
    h, w = mask.shape
    flat = mask.ravel()
    seen = np.zeros(h * w, dtype=bool)
    keep = np.zeros(h * w, dtype=bool)
    for start in np.flatnonzero(flat):
        if seen[start]:
            continue
        seen[start] = True
        stack = [int(start)]
        comp: list[int] = []
        head = 0
        while head < len(stack):
            idx = stack[head]
            head += 1
            comp.append(idx)
            y, x = divmod(idx, w)
            if y > 0 and flat[idx - w] and not seen[idx - w]:
                seen[idx - w] = True
                stack.append(idx - w)
            if y + 1 < h and flat[idx + w] and not seen[idx + w]:
                seen[idx + w] = True
                stack.append(idx + w)
            if x > 0 and flat[idx - 1] and not seen[idx - 1]:
                seen[idx - 1] = True
                stack.append(idx - 1)
            if x + 1 < w and flat[idx + 1] and not seen[idx + 1]:
                seen[idx + 1] = True
                stack.append(idx + 1)
        if len(comp) >= min_pixels:
            keep[comp] = True
    return keep.reshape(h, w)


def flood_outside(barrier: np.ndarray) -> np.ndarray:
    """True untuk piksel latar yang tersambung ke tepi gambar tanpa melewati barrier."""
    h, w = barrier.shape
    free = ~barrier
    outside = np.zeros((h, w), dtype=bool)
    stack: list[tuple[int, int]] = []
    for x in range(w):
        if free[0, x]:
            outside[0, x] = True
            stack.append((0, x))
        if free[h - 1, x]:
            outside[h - 1, x] = True
            stack.append((h - 1, x))
    for y in range(h):
        if free[y, 0] and not outside[y, 0]:
            outside[y, 0] = True
            stack.append((y, 0))
        if free[y, w - 1] and not outside[y, w - 1]:
            outside[y, w - 1] = True
            stack.append((y, w - 1))
    # Banjiri dengan antrean berindeks (lebih cepat daripada pop/append).
    head = 0
    while head < len(stack):
        y, x = stack[head]
        head += 1
        if y > 0 and free[y - 1, x] and not outside[y - 1, x]:
            outside[y - 1, x] = True
            stack.append((y - 1, x))
        if y + 1 < h and free[y + 1, x] and not outside[y + 1, x]:
            outside[y + 1, x] = True
            stack.append((y + 1, x))
        if x > 0 and free[y, x - 1] and not outside[y, x - 1]:
            outside[y, x - 1] = True
            stack.append((y, x - 1))
        if x + 1 < w and free[y, x + 1] and not outside[y, x + 1]:
            outside[y, x + 1] = True
            stack.append((y, x + 1))
    return outside


def cleanup_silhouette(silhouette: np.ndarray, rgb: np.ndarray) -> np.ndarray:
    """Buang sisa objek di luar garis potong dan tutup lubang yang salah potong.

    Koordinat dalam piksel resolusi penuh (2700x1472):
    - Frame 2: huruf Z di kiri kepala dan alas kaca di bawah sepatu.
    - Frame 4: alas kaca dan penyangganya di bawah kaki.
    - Frame 23: lubang di area celana yang bocor ke latar bawah.
    """
    mx = rgb.max(2)
    mn = rgb.min(2)
    alpha_mask = silhouette.copy()

    # --- Frame 2: huruf Z (kiri atas) ---
    # Buang semua siluet di area huruf Z, termasuk sisa hitam anti-aliasnya,
    # tetapi lindungi gelembung sabun yang berbatasan di kanan bawahnya.
    bubble_blue = (rgb[:, :, 2] - rgb[:, :, 0] > 10) & (rgb[:, :, 2] > 85)
    bubble_zone = np.zeros_like(alpha_mask)
    bubble_zone[150:340, 860:1070] = True
    bubble_protect = dilate(bubble_blue & bubble_zone, 10)
    z_erase = np.zeros_like(alpha_mask)
    z_erase[125:207, 840:906] = True
    alpha_mask[z_erase & ~bubble_protect] = False

    # --- Frame 2: alas kaca ---
    # Bagian bawah alas dan tepi kiri/kanan di luar sepatu.
    alpha_mask[368:430, 870:1125] = False
    alpha_mask[345:430, 870:926] = False
    alpha_mask[350:430, 1052:1125] = False
    # Penyangga kaca vertikal di antara kedua sepatu.
    alpha_mask[332:430, 977:993] = False

    # --- Frame 4: alas kaca ---
    # Simpan dulu bentuk sepatu kiri (oranye/hitam) yang berada di depan bibir kaca.
    from PIL import ImageDraw

    shoe_mask_img = Image.new("L", (alpha_mask.shape[1], alpha_mask.shape[0]), 0)
    ImageDraw.Draw(shoe_mask_img).polygon(
        [(1660, 346), (1654, 352), (1658, 362), (1668, 372), (1700, 372), (1706, 364), (1706, 346)],
        fill=255,
    )
    shoe_poly = np.asarray(shoe_mask_img) > 127
    shoe_keep = alpha_mask & shoe_poly
    # Buang seluruh bibir/cakram kaca mulai y=346, lalu kembalikan sepatu.
    alpha_mask[346:425, 1600:1860] = False
    alpha_mask[shoe_keep] = True
    # Sisi kiri/kanan alas kaca dan panel kaca vertikal di antara kedua kaki.
    alpha_mask[352:425, 1560:1600] = False
    alpha_mask[346:425, 1812:1890] = False
    alpha_mask[336:425, 1748:1774] = False
    alpha_mask[326:425, 1728:1748] = False

    # --- Frame 23: tutup lubang celana ---
    # Isi celah transparan di antara sisi kiri dan kanan siluet pada tiap baris.
    for y in range(1303, 1397):
        xs = np.flatnonzero(alpha_mask[y, 1250:1445]) + 1250
        if xs.size >= 2:
            alpha_mask[y, xs[0] : xs[-1] + 1] = True

    return alpha_mask


def main() -> None:
    rgb = np.asarray(Image.open(SRC).convert("RGB")).astype(np.int16)
    h, w, _ = rgb.shape
    mx = rgb.max(2)
    mn = rgb.min(2)
    # Garis putus-putus: putih terang dan netral. Garis yang lebih redup
    # (mis. tertutup bayangan/objek kaca) ikut diambil bila berada dekat latar
    # gelap, supaya pagar potong tidak bocor.
    bg_like = (mx < 85) & ((mx - mn) < 28)
    near_bg = dilate(bg_like, 12)
    white = ((mn > 185) & ((mx - mn) < 45)) | (
        (mn > 140) & ((mx - mn) < 55) & near_bg
    )

    # Tebalkan garis putus-putus supaya celahnya tertutup menjadi pagar utuh.
    barrier = dilate(white, DILATE_RADIUS)
    outside = flood_outside(barrier)
    inside = ~outside
    # Buang garis putih: kecilkan siluet melewati tebal garis.
    silhouette = erode(inside, ERODE_RADIUS)
    silhouette = remove_small_components(silhouette, 1500)
    silhouette = cleanup_silhouette(silhouette, rgb)

    # Tepi halus.
    alpha_img = Image.fromarray((silhouette * 255).astype(np.uint8)).filter(
        ImageFilter.GaussianBlur(1.1)
    )
    alpha = np.asarray(alpha_img).astype(np.float32) / 255.0
    # Hindari bayangan tipis di luar siluet akibat blur.
    alpha = np.clip((alpha - 0.08) / 0.84, 0.0, 1.0)

    # Simpan potongan resolusi penuh + info ke PNG per frame? Cukup simpan sheet
    # dan crop per frame berdasarkan kotak FRAMES yang sudah ada di aplikasi.
    full = np.dstack([rgb.astype(np.uint8), (alpha * 255).astype(np.uint8)])
    Image.fromarray(full, "RGBA").save(OUT_FRAMES / "_full-cut.png")

    # Perkecil ke ukuran sheet dengan warna pra-kali-alpha supaya tepi tidak gelap.
    premult = rgb.astype(np.float32) * alpha[..., None]
    premul_img = Image.fromarray(np.clip(premult, 0, 255).astype(np.uint8), "RGB").resize(
        (SHEET_W, SHEET_H), Image.LANCZOS
    )
    alpha_small = Image.fromarray((alpha * 255).astype(np.uint8)).resize(
        (SHEET_W, SHEET_H), Image.LANCZOS
    )
    a_small = np.asarray(alpha_small).astype(np.float32) / 255.0
    p_small = np.asarray(premul_img).astype(np.float32)
    rgb_small = np.zeros_like(p_small)
    mask = a_small > 0.001
    rgb_small[mask] = p_small[mask] / a_small[mask][..., None]
    sheet = np.dstack([np.clip(rgb_small, 0, 255).astype(np.uint8), (a_small * 255).astype(np.uint8)])
    sheet_img = Image.fromarray(sheet, "RGBA")
    OUT_SHEET.parent.mkdir(parents=True, exist_ok=True)
    OUT_FRAMES.mkdir(parents=True, exist_ok=True)
    sheet_img.save(OUT_SHEET)
    sheet_img.save(OUT_ROOT)

    # Pratinjau di atas latar terang supaya hasil potong mudah dilihat.
    bg = Image.new("RGBA", (SHEET_W, SHEET_H), (246, 248, 252, 255))
    bg.alpha_composite(sheet_img)
    bg.convert("RGB").save(OUT_FRAMES / "_preview-light.png")
    bg_dark = Image.new("RGBA", (SHEET_W, SHEET_H), (24, 26, 32, 255))
    bg_dark.alpha_composite(sheet_img)
    bg_dark.convert("RGB").save(OUT_FRAMES / "_preview-dark.png")
    # Potongan per karakter (26 PNG transparan) memakai kotak FRAMES aplikasi.
    import json
    import re

    frames_src = (ROOT / "src" / "lib" / "spriteFrames.ts").read_text()
    for match in re.finditer(
        r"id: (\d+), row: (\d+), col: (\d+), x: (\d+), y: (\d+), w: (\d+), h: (\d+)",
        frames_src,
    ):
        fid, _row, _col, fx, fy, fw, fh = (int(v) for v in match.groups())
        pad = 4
        box = (
            max(0, fx - pad),
            max(0, fy - pad),
            min(SHEET_W, fx + fw + pad),
            min(SHEET_H, fy + fh + pad),
        )
        sheet_img.crop(box).save(OUT_FRAMES / f"frame-{fid:02d}.png")
    print("selesai", OUT_SHEET, "alpha frac", float((a_small > 0.5).mean()))


if __name__ == "__main__":
    main()
