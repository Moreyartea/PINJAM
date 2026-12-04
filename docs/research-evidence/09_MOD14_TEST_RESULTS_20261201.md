# Hasil pengujian MOD-14 — pembaruan 1 Desember 2026

Tanggal pembaruan: **1 Desember 2026 (WIB)**. Snapshot yang dirujuk: `integration/fullstack-mod14-review`, commit `1123ef5c690c9adee09d7e7a377ff4228dc1ffa2`. Tidak ada suite tes atau transaksi tambahan yang dijalankan saat dokumentasi ini.

**Kategori bukti:** SOURCE = implementasi/tes pada commit yang disebutkan; LOG-HIST = artefak eksekusi terdahulu yang kini dibaca; REPORTED-MANUAL = hasil observasi yang dilaporkan pengguna, bukan disaksikan ulang penyusun; SCREENSHOT = gambar yang benar-benar tersedia; NOT VERIFIED = bukti belum lengkap. PASS otomatis dan PASS manual adalah kategori terpisah.

## Ruang lingkup dan versi

Dokumen ini adalah addendum atas [bukti tes lama](05_TEST_EVIDENCE.md) dan [kesiapan jurnal lama](08_JOURNAL_READINESS.md). Pernyataan placeholder pada arsip lama berlaku pada snapshot A `ce60a6d`; bukan status UI pada commit integrasi ini. UI dibawa melalui `b77dfa8`, navigasi `3e3b9c4`, dan commit route/test `1123ef5`. Tidak mengubah arti maupun isi arsip lama.

Lingkungan manual menurut pengguna: `http://localhost:3001`, Supabase PINJAM_TESTING. Identitas akun, UUID fixture, isi catatan aktual dan audit ID tidak disertakan. Tidak dilakukan pembacaan database ulang. URL testing dan commit bukan bukti mandiri bahwa setiap tindakan manual telah terikat ke SHA tersebut; binding berasal dari konteks pengguna dan riwayat integrasi.

## A. Pengujian otomatis historis

| Cakupan | Hasil aktual dari artefak | Status | Tanggal eksekusi | Referensi bukti |
|---|---|---|---|---|
| Seluruh frontend |410 PASS,0 FAIL;51 file | PASS — LOG-HIST | 2026-11-30T22:59:22.107000+07:00 dari startTime JSON | AUTO-FE |
| UI MOD-14 |37 kasus PASS | PASS — LOG-HIST | Run frontend di atas | AUTO-FE; subset mod14_ui |
| Adapter API MOD-14 |3 kasus PASS | PASS — LOG-HIST | Run frontend di atas | AUTO-FE; subset mod14_api_adapter |
| Seluruh backend unit/mock |378 PASS,0 FAIL,0 skipped;12 kelompok perintah | PASS — LOG-HIST | Timestamp absolut tidak tertulis di log; sebelum dokumentasi ini | AUTO-BE |
| Typecheck | Log tsc tersedia; exit0 dicatat pada proses integrasi terdahulu | PASS — LOG-HIST/catatan eksekusi | Belum tercatat lengkap pada artefak | AUTO-TSC |
| Build Webpack | Kompilasi dan tipe selesai,70/70 halaman statis, finalisasi build | PASS — LOG-HIST | Belum tercatat lengkap pada artefak | AUTO-BUILD |
| ESLint |0 error,6 warning existing pada tes email | PASS dengan warning — LOG-HIST | Belum tercatat lengkap pada artefak | AUTO-LINT |

Tidak menjumlahkan37/3 dengan410 karena merupakan subset. Angka lama353/313/366 tetap historis dan tidak ditambahkan ke410/378. Build time yang muncul di raw log bukan pengukuran response time aplikasi. Build Webpack tidak membuktikan bundle/deployment Cloudflare Workers berhasil.

Kode tes yang ditelusuri: `src/features/admin/__tests__/admin-corrections.test.tsx`, `src/services/api/__tests__/admin-corrections-api.test.ts`, `src/app/api/__tests__/route-entrypoints.test.ts`, dan `tests/admin/transaction-corrections.test.ts`. Kode terkait ditelusuri pada commit lokal `1123ef5c690c9adee09d7e7a377ff4228dc1ffa2`; gunakan `git show <SHA>:<path>` pada repository yang memiliki commit tersebut. Tidak menganggap commit integrasi ini sudah tersedia di GitHub. Source tidak disalin ke ZIP.

## B. Pengujian manual yang dilaporkan pengguna

Sumber langsung untuk pencatatan: enam pernyataan pengguna dalam permintaan pembaruan dokumentasi tanggal1Desember2026. Tanggal/jam pelaksanaan aktual **belum diberikan**; tanggal laporan tidak dianggap tanggal pengujian. PASS di tabel berarti **REPORTED-MANUAL**, bukan hasil eksekusi baru, observasi langsung penyusun, atau verifikasi database independen.

| ID | Skenario | Hasil aktual yang dilaporkan | Status | Tanggal eksekusi | Referensi bukti |
|---|---|---|---|---|---|
| M14-01 | Pencarian UUID loan | Pencarian UUID loan berhasil. | PASS — REPORTED-MANUAL | Belum diberikan; dilaporkan2026-12-01 | Pernyataan pengguna M14-01; screenshot belum tersedia |
| M14-02 | Eligibility field | Backend mengembalikan eligibility field koreksi. | PASS — REPORTED-MANUAL | Belum diberikan; dilaporkan2026-12-01 | Pernyataan pengguna M14-02; screenshot belum tersedia |
| M14-03 | Simpan koreksi catatan inspeksi | Koreksi catatan inspeksi berhasil disimpan. | PASS — REPORTED-MANUAL | Belum diberikan; dilaporkan2026-12-01 | Pernyataan pengguna M14-03; screenshot belum tersedia |
| M14-04 | Audit koreksi | Audit log TRANSACTION_CORRECTED berhasil ditampilkan. | PASS — REPORTED-MANUAL | Belum diberikan; dilaporkan2026-12-01 | Pernyataan pengguna M14-04; screenshot belum tersedia |
| M14-05 | Persistensi sesudah pemuatan ulang | Nilai baru tetap muncul setelah pemuatan ulang. | PASS — REPORTED-MANUAL | Belum diberikan; dilaporkan2026-12-01 | Pernyataan pengguna M14-05; screenshot belum tersedia |
| M14-06 | Invarian status loan | Status loan tetap RETURNED. | PASS — REPORTED-MANUAL | Belum diberikan; dilaporkan2026-12-01 | Pernyataan pengguna M14-06; screenshot belum tersedia |

Batas hasil: M14-03 membuktikan menurut laporan pengguna satu koreksi **catatan inspeksi**, bukan seluruh allowlist. M14-04 hanya memastikan aksi audit terlihat; belum membuktikan actor, reason, timestamp serta before/after lengkap atau ketahanan rollback. M14-06 hanya memastikan status loan RETURNED tetap; tidak otomatis membuktikan semua kolom booking, unit, fine, QR atau lifecycle_seq tidak berubah. Keenam observasi dapat berasal dari satu alur manual yang sama, bukan enam transaksi independen.

## C. Screenshot dan lampiran

Pencarian raster `.png/.jpg/.jpeg/.webp` pada folder proyek utama dan worktree integrasi, dengan pengecualian dependency/build/Git/temp privat, tidak menemukan gambar. Tidak memeriksa Downloads atau perangkat pengguna; tangkapan yang ada di luar workspace belum menjadi lampiran paket ini.

| Bukti gambar | Lokasi yang direncanakan, bukan file tersedia | Status |
|---|---|---|
| M14-01: Pencarian UUID loan | `screenshots/M14-01-context.png` | BELUM TERSEDIA — PLACEHOLDER |
| M14-02: Eligibility field | `screenshots/M14-02-eligibility.png` | BELUM TERSEDIA — PLACEHOLDER |
| M14-03: Simpan koreksi catatan inspeksi | `screenshots/M14-03-inspection-note.png` | BELUM TERSEDIA — PLACEHOLDER |
| M14-04: Audit koreksi | `screenshots/M14-04-audit.png` | BELUM TERSEDIA — PLACEHOLDER |
| M14-05: Persistensi sesudah pemuatan ulang | `screenshots/M14-05-reload.png` | BELUM TERSEDIA — PLACEHOLDER |
| M14-06: Invarian status loan | `screenshots/M14-06-loan-status.png` | BELUM TERSEDIA — PLACEHOLDER |

Tidak membuat PNG tiruan. ZIP hanya menyertakan `screenshots/README_PLACEHOLDERS.md` untuk rencana dan redaksi. Gambar publik tidak boleh berisi token, QR operasional, password, signed/recovery URL, identitas mahasiswa, email pribadi atau data fixture sensitif.

## D. Skenario manual MOD-14 yang belum dibuktikan

Koreksi dua nama perwakilan; field tidak eligible; validasi UUID/reason/panjang/nilai; pembatalan dialog; akses tanpa sesi/role salah/ADMIN nonaktif; expected_value stale dan409; replay key identik/payload berbeda; double-submit dan concurrency; timeout/hasil ambigu; error GET/POST; audit before/after lengkap; rollback dan invarian lintas entitas. Tes otomatis terkait tidak mengubah status manualnya menjadi PASS. Status dan gate per kasus tersedia pada [10_UAT_CHECKLIST_20261201.md](10_UAT_CHECKLIST_20261201.md).

## E. Register artefak otomatis

Raw log dibaca lokal, **tidak dibundel** karena dapat memuat identitas/path atau fixture. Paket v2 menyertakan ringkasan tersanitasi `evidence/automated-summary.json`; ringkasan adalah turunan, bukan raw log atau rekaman ulang. Hash berikut mengidentifikasi raw file, tetapi tidak mengotentikasi log atau membuktikan SHA Git tanpa catatan eksekusi pendamping.

| ID | Nama raw file historis | SHA-256 |
|---|---|---|
| AUTO-FE | `pinjam-fullstack-mod14-frontend.json` pada `/tmp/` mesin inventarisasi | `88b9679add36dca8860706182cb710093d297189fdd879e0017abf574b3d1465` |
| AUTO-BE | `pinjam-fullstack-mod14-backend.log` pada `/tmp/` mesin inventarisasi | `fa3f2378466ce0ceb8c364feeec75958b16417a2684af4628bc2c81eec373414` |
| AUTO-TSC | `pinjam-fullstack-mod14-typecheck.log` pada `/tmp/` mesin inventarisasi | `991f61639271510401afc9d7e5df795cafa82589a7b9126db097d6b246c23dc9` |
| AUTO-BUILD | `pinjam-fullstack-mod14-build.log` pada `/tmp/` mesin inventarisasi | `816a697f22bc9f1a47350d9d18b90d9eda0001001dcf82f31ef93e39a4d27055` |
| AUTO-LINT | `pinjam-fullstack-mod14-lint.log` pada `/tmp/` mesin inventarisasi | `0e8214cdd474b7d93d2124293aa3338ecba431729ae3ea7ae6e6a884e88433d1` |

## F. Kesimpulan terbatas

**Alur utama koreksi catatan inspeksi dinyatakan PASS berdasarkan laporan manual pengguna**, dengan audit tampil, nilai bertahan setelah reload dan loan tetap RETURNED. Screenshot, tanggal eksekusi dan pengujian negatif/ketahanan belum lengkap. Tidak menyatakan seluruh MOD-14, seluruh UAT PINJAM, performa, keamanan menyeluruh atau kesiapan production telah lulus. Tahap dokumentasi ini tidak melakukan transaksi atau pengujian tambahan.
