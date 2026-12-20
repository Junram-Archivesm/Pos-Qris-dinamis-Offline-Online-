# Code Review — Kumpulan Source Code Kasir Pro Gen Z

Arsip ini dibuat dari riwayat Git lokal sampai 20 Desember 2026.

- **Total file ZIP**: 70
- **Snapshot per commit**: 69 ZIP, urut dari commit pertama sampai HEAD `8e73a24`.
- **Snapshot kondisi kerja terbaru**: 1 ZIP (`070-terbaru-2026-12-20.zip`), termasuk perubahan yang belum di-commit.
- **Isi tiap ZIP**: folder `source/` berisi kode sumber, konfigurasi, server, skrip, dan dokumen yang dilacak Git; file `CODE_REVIEW.md` berisi ringkasan review otomatis commit tersebut.
- **Dikecualikan**: `node_modules/`, `dist/`, `data/`, `shots/`, `.env.local`, `public/ort/` (runtime ONNX), `demo/`, dan gambar besar `image_to_motion.png`.

## Catatan review

Review di sini adalah ringkasan otomatis dari metadata commit, statistik diff, dan daftar file berubah. Ini bukan penilaian manual baris per baris. Untuk memeriksa satu versi, ekstrak ZIP lalu jalankan `npm install` dan `npm run build` di folder `source/`.

Pada saat arsip dibuat, `origin/main` berada di `12e21b1`, sedangkan branch `main` lokal sudah sampai `8e73a24` (13 commit belum ter-push) dan masih ada perubahan kerja belum di-commit. Snapshot terbaru di ZIP 070 memuat kondisi kerja tersebut.

## Daftar ZIP (urut dari awal ke terbaru)

| No | Commit | Tanggal | Judul | File | Baris | File ZIP |
|---:|---|---|---|---:|---|---|
| 001 | `17c80fd` | 2026-11-15 | Initial cloud project | 0 | +0 / -0 | `001-17c80fd-2026-11-15.zip` |
| 002 | `17afa8f` | 2026-11-15 | Import cloud project files | 0 | +0 / -0 | `002-17afa8f-2026-11-15.zip` |
| 003 | `2f590c2` | 2026-11-29 | first commit | 113 | +35662 / -0 | `003-2f590c2-2026-11-29.zip` |
| 004 | `cd219fe` | 2026-11-29 | first commit | 1 | +1 / -0 | `004-cd219fe-2026-11-29.zip` |
| 005 | `87b25d6` | 2026-11-29 | first commit | 1 | +1 / -0 | `005-87b25d6-2026-11-29.zip` |
| 006 | `7f613b1` | 2026-11-29 | Add rank medals to every best-seller list | 6 | +61 / -8 | `006-7f613b1-2026-11-29.zip` |
| 007 | `2f6c2b7` | 2026-11-29 | Keep deploy bundle small and make static hosting behave | 6 | +142 / -17 | `007-2f6c2b7-2026-11-29.zip` |
| 008 | `207dae4` | 2026-11-29 | Show the split-bill QRIS amount on the customer mirror | 4 | +36 / -5 | `008-207dae4-2026-11-29.zip` |
| 009 | `df2e50b` | 2026-11-30 | Add project README and ignore rules | 1 | +27 / -0 | `009-df2e50b-2026-11-30.zip` |
| 010 | `876d9ef` | 2026-11-30 | Add project README and ignore rules | 1 | +16 / -0 | `010-876d9ef-2026-11-30.zip` |
| 011 | `9fa3661` | 2026-11-30 | Add build configuration and app entry point | 5 | +113 / -0 | `011-9fa3661-2026-11-30.zip` |
| 012 | `c5f7b67` | 2026-11-30 | Add shell layout, shared types and build prune script | 2 | +310 / -0 | `012-c5f7b67-2026-11-30.zip` |
| 013 | `8e1de27` | 2026-11-30 | Add mirror channel, formatting, hash routing and PIN helpers | 4 | +435 / -0 | `013-8e1de27-2026-11-30.zip` |
| 014 | `9601e83` | 2026-11-29 | Merge remote-tracking branch 'origin/main' | 0 | +0 / -0 | `014-9601e83-2026-11-29.zip` |
| 015 | `2c2f41c` | 2026-12-01 | Add full app source, pages, server and image assets | 3 | +12 / -2 | `015-2c2f41c-2026-12-01.zip` |
| 016 | `3a95f7e` | 2026-12-01 | Add app shell and global store | 1 | +395 / -0 | `016-3a95f7e-2026-12-01.zip` |
| 017 | `fafd96d` | 2026-12-01 | Add global store provider for offline app state | 1 | +348 / -0 | `017-fafd96d-2026-12-01.zip` |
| 018 | `434440d` | 2026-12-01 | Complete the global store provider | 1 | +393 / -0 | `018-434440d-2026-12-01.zip` |
| 019 | `8f88247` | 2026-12-01 | Speak every important notification, payments and page summaries | 6 | +118 / -4 | `019-8f88247-2026-12-01.zip` |
| 020 | `7391055` | 2026-12-01 | Keep the cashier layout usable on phones and small tablets | 1 | +228 / -0 | `020-7391055-2026-12-01.zip` |
| 021 | `83d4a7a` | 2026-12-01 | Print the uploaded store logo on receipts and their shared image | 2 | +92 / -8 | `021-83d4a7a-2026-12-01.zip` |
| 022 | `d81c982` | 2026-12-01 | Give the report PDF a branded template with logo, colour and KPI cards | 2 | +453 / -164 | `022-d81c982-2026-12-01.zip` |
| 023 | `40f09b7` | 2026-12-01 | Add a customisable glass gradient to the appearance settings | 5 | +248 / -4 | `023-40f09b7-2026-12-01.zip` |
| 024 | `048585f` | 2026-12-01 | Keep the tip out of the QRIS amount when tip tags are enabled | 4 | +69 / -3 | `024-048585f-2026-12-01.zip` |
| 025 | `2acafa6` | 2026-12-01 | Add a ready-for-cashier action to the kitchen board | 2 | +43 / -11 | `025-2acafa6-2026-12-01.zip` |
| 026 | `683b4ed` | 2026-12-01 | Detect and allow manual LAN address for multi-device pairing | 5 | +305 / -4 | `026-683b4ed-2026-12-01.zip` |
| 027 | `940bea7` | 2026-12-01 | Add an optional customer note to the cashier payment flow | 2 | +17 / -0 | `027-940bea7-2026-12-01.zip` |
| 028 | `d7fdfaf` | 2026-12-01 | Add printable customer stamp cards with QR scanning and a second receipt QR | 11 | +1347 / -4 | `028-d7fdfaf-2026-12-01.zip` |
| 029 | `d9bf03b` | 2026-12-01 | Add optional product expiry dates with reminder alerts and shift summary | 8 | +398 / -1 | `029-d9bf03b-2026-12-01.zip` |
| 030 | `2d122bb` | 2026-12-02 | Add optional AssistiveTouch shortcuts and customisable receipt styling | 10 | +872 / -34 | `030-2d122bb-2026-12-02.zip` |
| 031 | `4d45670` | 2026-12-02 | Fix dark-mode shell grid overriding the mobile single-column layout | 1 | +27 / -1 | `031-4d45670-2026-12-02.zip` |
| 032 | `956f7c9` | 2026-12-02 | Gate cashier pickup behind the kitchen ready step | 7 | +102 / -41 | `032-956f7c9-2026-12-02.zip` |
| 033 | `b09c7f9` | 2026-12-02 | Add a live analytics panel to the reports page | 5 | +1764 / -0 | `033-b09c7f9-2026-12-02.zip` |
| 034 | `bb710df` | 2026-12-02 | Add a WhatsApp panel with chat, scheduler and bulk sending | 5 | +1239 / -4 | `034-bb710df-2026-12-02.zip` |
| 035 | `ad23c1d` | 2026-12-03 | Warn before WhatsApp Web login that features 1-3 are community-built | 2 | +44 / -1 | `035-ad23c1d-2026-12-03.zip` |
| 036 | `70a7722` | 2026-12-03 | Export dashboard detail to a designed spreadsheet and a modern PDF | 2 | +1524 / -4 | `036-70a7722-2026-12-03.zip` |
| 037 | `cac5651` | 2026-12-03 | Scroll the sidebar menu on its own so items stop overlapping | 2 | +121 / -35 | `037-cac5651-2026-12-03.zip` |
| 038 | `942b7e4` | 2026-12-03 | Round PIN keys, show bundle contents to customers, and add bulk CSV + delay | 11 | +253 / -33 | `038-942b7e4-2026-12-03.zip` |
| 039 | `ed3f35a` | 2026-12-03 | Add payroll schedules with animated reminders and an RB cost guardrail | 6 | +703 / -2 | `039-ed3f35a-2026-12-03.zip` |
| 040 | `08c050e` | 2026-12-03 | Add optional Google Drive and Sheets backup via GIS and Drive REST v3 | 9 | +1069 / -0 | `040-08c050e-2026-12-03.zip` |
| 041 | `f3f4b1d` | 2026-12-03 | Add a glass background image upload and turn the sidebar into a capsule | 6 | +226 / -14 | `041-f3f4b1d-2026-12-03.zip` |
| 042 | `386cb65` | 2026-12-04 | Add note attachments and print the store logo as a watermark in dashboard exports | 7 | +587 / -18 | `042-386cb65-2026-12-04.zip` |
| 043 | `447bf8b` | 2026-12-05 | Add WhatsApp auto-send, themed chart exports, banner carousel, and Gen Z branding | 21 | +1208 / -192 | `043-447bf8b-2026-12-05.zip` |
| 044 | `00affb2` | 2026-12-05 | Merge remote scaffold history into main | 0 | +0 / -0 | `044-00affb2-2026-12-05.zip` |
| 045 | `5e7eeba` | 2026-12-06 | Add analytics charts, staged loading, and onboarding polish | 28 | +3751 / -110 | `045-5e7eeba-2026-12-06.zip` |
| 046 | `ea4d888` | 2026-12-06 | Add member loyalty points and shake the PIN card on a wrong PIN | 9 | +500 / -9 | `046-ea4d888-2026-12-06.zip` |
| 047 | `95be009` | 2026-12-07 | Add real-time QR card scanning and WhatsApp stamp updates, fit the glass background, and keep QRIS blue | 10 | +413 / -19 | `047-95be009-2026-12-07.zip` |
| 048 | `6ec2167` | 2026-12-07 | Add bank transfer payments, installable PWA with push notifications, and fix the customer mirror button | 32 | +6787 / -1441 | `048-6ec2167-2026-12-07.zip` |
| 049 | `b1ae61f` | 2026-12-07 | Keep stamp card, thermal receipt, and price label colors when printing | 3 | +28 / -5 | `049-b1ae61f-2026-12-07.zip` |
| 050 | `979f5a8` | 2026-12-07 | Add stamp card PNG download | 2 | +202 / -0 | `050-979f5a8-2026-12-07.zip` |
| 051 | `a661abd` | 2026-12-11 | Add HPP calculator with AI, radial sales chart, and infrared stock scanning | 21 | +3192 / -57 | `051-a661abd-2026-12-11.zip` |
| 052 | `1b71ab8` | 2026-12-12 | Update service worker to refresh cache and load the newest version automatically | 3 | +77 / -0 | `052-1b71ab8-2026-12-12.zip` |
| 053 | `57b9d45` | 2026-12-12 | Add payment method dashboard, voucher card sharing, and voucher reservation until payment | 10 | +899 / -42 | `053-57b9d45-2026-12-12.zip` |
| 054 | `5dc7ac4` | 2026-12-13 | Add AI object detection with DeepSeek and browser AI fallback, dashboard exports, and mirror updates | 19 | +1478 / -136 | `054-5dc7ac4-2026-12-13.zip` |
| 055 | `4274994` | 2026-12-13 | Turn the weekly half-circle diagram into a segmented radial progress bar | 2 | +72 / -67 | `055-4274994-2026-12-13.zip` |
| 056 | `12e21b1` | 2026-12-14 | Add activity log with IP, shift recap, denser barcode scanning with torch, and unpaid bill sharing rules | 20 | +1449 / -141 | `056-12e21b1-2026-12-14.zip` |
| 057 | `270d2a6` | 2026-12-15 | Add secure login hashing, weekly/spline chart fixes, shift chart, per-item label barcodes, recipe AI input, mirror cleanup, and activity log filters | 22 | +791 / -269 | `057-270d2a6-2026-12-15.zip` |
| 058 | `7c40776` | 2026-12-15 | Add idea hub features, offline recipe fallback, smart receipt QR, drawer photo proof, mirror mascot, and always show all payment methods in close shift | 15 | +2247 / -14 | `058-7c40776-2026-12-15.zip` |
| 059 | `2b97fd4` | 2026-12-16 | Remove canceled idea hub features and their related code | 8 | +10 / -1153 | `059-2b97fd4-2026-12-16.zip` |
| 060 | `600d58c` | 2026-12-16 | Move idea hub features into their matching pages and remove the Ide Fitur menu | 8 | +397 / -512 | `060-600d58c-2026-12-16.zip` |
| 061 | `319a2ae` | 2026-12-16 | Remove leftover Ide Fitur labels and styles | 2 | +5 / -19 | `061-319a2ae-2026-12-16.zip` |
| 062 | `3595272` | 2026-12-17 | Match weekly gauge to segmented daily colors and apply receipt template to shared image | 4 | +140 / -93 | `062-3595272-2026-12-17.zip` |
| 063 | `7a5ff60` | 2026-12-17 | Render weekly gauge as radial ticks with per-day colored fill | 2 | +68 / -64 | `063-7a5ff60-2026-12-17.zip` |
| 064 | `23b9ffc` | 2026-12-17 | Keep digital-only orders out of kitchen queue and label digital items | 7 | +126 / -11 | `064-23b9ffc-2026-12-17.zip` |
| 065 | `4ddf90d` | 2026-12-17 | Auto-set order type to online for digital-only orders | 5 | +51 / -10 | `065-4ddf90d-2026-12-17.zip` |
| 066 | `8c89763` | 2026-12-17 | Add WhatsApp debt reminder to receivables and update deferred bill hint | 6 | +160 / -4 | `066-8c89763-2026-12-17.zip` |
| 067 | `00ce2c9` | 2026-12-17 | Add customer WhatsApp phone and reminder templates to deferred bills and receivables | 5 | +204 / -13 | `067-00ce2c9-2026-12-17.zip` |
| 068 | `45832a2` | 2026-12-18 | Add mobile bottom navigation and exclude digital products from low stock | 4 | +707 / -2 | `068-45832a2-2026-12-18.zip` |
| 069 | `8e73a24` | 2026-12-18 | Fix mobile sheet clicks, dark liquid contrast, and add fullscreen on touch | 4 | +64 / -2 | `069-8e73a24-2026-12-18.zip` |
| 070 | `terbaru` | 2026-12-20 | Kondisi kerja terbaru belum di-commit | 176 | - | `070-terbaru-2026-12-20.zip` |

