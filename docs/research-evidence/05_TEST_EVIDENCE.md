# Bukti pengujian dan batas validasi

Tanggal inventarisasi: **30 November 2026 (WIB)**. Tidak ada pengujian live atau transaksi Supabase yang dijalankan dalam inventarisasi ini.

**Provenance dan kepastian**

- **A / SOURCE**: source diperiksa pada branch aktif `fix/frontend-navigation-review`, commit `ce60a6dd352f8030b9aa46a0727424ca88b063d6`. Bukti implementasi, bukan bukti semua jalur berhasil dijalankan.
- **B / SOURCE**: source dibaca melalui ref lokal `integration/backend-final`, commit `8d1db7b1f41ad7abaa4ff0fec03620bab749156d`, tanpa checkout. Ref lokal `origin/integration/backend-final` menunjuk commit sama; tidak dilakukan pemeriksaan GitHub baru.
- **REQ**: kebutuhan/desain pada PRD atau kontrak; belum otomatis menjadi hasil pengujian.
- **LOG-HIST**: log eksekusi terdahulu masih tersedia dan ringkasannya diperiksa; bukan eksekusi ulang sekarang. Pengikatan log ke commit memerlukan provenance tambahan.
- **REPORTED**: laporan repository atau pernyataan pengguna; tidak setara hasil eksperimen yang diverifikasi ulang.
- **NOT VERIFIED / GAP**: bukti belum tersedia atau implementasi belum lengkap pada snapshot yang diperiksa.

Klaim berlaku pada snapshot yang disebutkan. Data pribadi, isi token/QR, URL bertanda tangan, dan kredensial tidak dimasukkan.

## Metode inventarisasi dan bukan eksekusi ulang

Diperiksa: konfigurasi framework, kode test, laporan repository dan ringkasan log lokal terdahulu. **Tidak ada suite yang dijalankan ulang, login, scan live, upload, pengiriman email, atau transaksi UAT** dalam tugas ini. Jumlah PASS di bawah memiliki provenance dan cakupan berbeda; tidak boleh dijumlahkan menjadi total eksperimen.

## Framework dan cakupan teknis

| Jenis | Konfigurasi/source | Yang dibuktikan dan yang tidak |
|---|---|---|
| Unit/integration frontend | [vitest.config.mts](../../vitest.config.mts), [package.json](../../package.json), `npm run test:unit:fe` | Vitest + Testing Library/jsdom; perilaku komponen dengan adapter/mock, bukan kamera fisik atau seluruh cloud |
| Suite bernama E2E | [src/e2e](../../src/e2e), [FRONTEND_E2E_TEST_REPORT.md](../../FRONTEND_E2E_TEST_REPORT.md) | Laporan menyebut integration/mock isolation; jangan disebut browser E2E live Supabase |
| Backend | [tests/register-paths.mjs](../../tests/register-paths.mjs), [tests/auth](../../tests/auth), [tests/be4](../../tests/be4), [tests/be5](../../tests/be5), [tests/admin](../../tests/admin) | Node test runner/domain dependency injection; sebagian suite live terpisah. Adanya `live-supabase.test.ts` bukan bukti pernah dijalankan |
| SQL nyata lokal | [supabase/tests/run-return-idempotency-local.mjs](../../supabase/tests/run-return-idempotency-local.mjs), [supabase/tests/run-late-pickup-local.mjs](../../supabase/tests/run-late-pickup-local.mjs), [supabase/tests/run-backend-final-local.mjs](../../supabase/tests/run-backend-final-local.mjs) | Harness cluster terisolasi dan SQL regression; laporannya tidak mewakili RLS/Storage/Auth di deployment aktual |
| Validasi statis/build | [package.json](../../package.json) scripts typecheck/lint/build | Kompilasi/tipe/kualitas statis; bukan keberhasilan transaksi operasional |

## Register hasil historis

| ID | Hasil yang tersedia | Cakupan/provenance | Kepastian dan batas |
|---|---|---|---|
| T01 | **353 PASS, 0 FAIL**, 48 file test frontend | Ringkasan `/tmp/pinjam-sidebar-frontend.log` dibaca; source A mempunyai48 file `*.test.ts/tsx` | **LOG-HIST**; jumlah berkas cocok, tetapi log tidak memuat attestation SHA source; tidak dijalankan ulang |
| T02 | **52 PASS, 0 FAIL**, 4 file test terkait navigasi | `/tmp/pinjam-sidebar-tests.log` | **LOG-HIST**; subset T01, jangan ditambahkan ke353 |
| T03 | Typecheck dilaporkan PASS | `/tmp/pinjam-sidebar-typecheck.log` hanya memuat pemanggilan `tsc --noEmit` tanpa error | Log konsisten dengan laporan pengguna, tetapi exit code historis tidak tersimpan di log; **LOG-HIST + REPORTED** |
| T04 | ESLint **0 error, 6 warning** | `/tmp/pinjam-sidebar-lint.log`; warning unused vars pada test email/outbox | **LOG-HIST**; bukan0warning |
| T05 | Build menampilkan hasil route/build | `/tmp/pinjam-sidebar-build.log`, pengguna melaporkan build PASS | **LOG-HIST + REPORTED**; exit code dan konfigurasi build historis tidak dikumpulkan ulang; bukan bukti cloud siap |
| T06 | Root→login, sidebar ADMIN dan STAFF visual PASS; KOMTING visual belum diuji | Pernyataan review pengguna sebelum commit navigasi | **REPORTED/manual**; tidak ada screenshot/case sheet terlampir pada paket ini |
| T07 | Backend313/313, frontend278/278, return58/58, PostgreSQL return4 kelompok, smoke READ-ONLY12/12 | [BACKEND_HANDOFF_PINJAM.md](../../BACKEND_HANDOFF_PINJAM.md) v1.1.0 | **REPORTED**; snapshot/stage lama, return58 subset; smoke bukan UAT mutatif |
| T08 | Backend integrasi366/366, frontend baseline284/284, PostgreSQL025→028, typecheck/Turbopack/Webpack PASS | Riwayat pekerjaan yang dilaporkan pengguna untuk B | **REPORTED**; raw `/tmp/pinjam-backend-integration-review/backend.log` dan `sql-results.json` tidak ditemukan saat inventarisasi; tidak boleh dianggap eksekusi pada A |
| T09 | SQL019/020,021,022,023/024 dilaporkan lulus regresi lokal | [SQL_MIGRATION_019_020_REVIEW.md](../../SQL_MIGRATION_019_020_REVIEW.md), [SQL_MIGRATION_021_REVIEW.md](../../SQL_MIGRATION_021_REVIEW.md), [SQL_MIGRATION_022_REVIEW.md](../../SQL_MIGRATION_022_REVIEW.md), [SQL_MIGRATION_023_024_REVIEW.md](../../SQL_MIGRATION_023_024_REVIEW.md) | **REPORTED**; laporan meliputi rollback/concurrency dan populated upgrade, belum diverifikasi ulang sekarang |
| T10 | MOD-13 deactivation UI dilaporkan PASS | [UAT_ADMIN_ASSIGNMENTS_REPORT.md](../../UAT_ADMIN_ASSIGNMENTS_REPORT.md) dan konfirmasi pengguna | **REPORTED/manual historis**; satu modul tidak membuktikan seluruh UAT |
| T11 | UAT return remote dan UAT menyeluruh belum selesai | [BACKEND_HANDOFF_PINJAM.md](../../BACKEND_HANDOFF_PINJAM.md) dan konteks pengguna | **GAP**; jangan tulis seluruh sistem telah lulus UAT |

## Integritas log yang masih tersedia

Digest dihitung saat inventarisasi; log tetap di luar repository. Hash menjaga identitas artefak setelah pencatatan, bukan membuktikan log otentik atau mengikat otomatis ke commit. Log mentah tidak disalin karena dapat berisi path lokal/metadata.

| Log lokal historis | SHA-256 |
|---|---|
| `/tmp/pinjam-sidebar-frontend.log` | `4be1bb57896e52bec6f296628277259c877ac499667ba49c5abb8f2bb7adcff8` |
| `/tmp/pinjam-sidebar-tests.log` | `54f68da3775bb9ad68ec0a88a5b43cfc8ffc8732e709b289cf56d8d73ae40601` |
| `/tmp/pinjam-sidebar-typecheck.log` | `991f61639271510401afc9d7e5df795cafa82589a7b9126db097d6b246c23dc9` |
| `/tmp/pinjam-sidebar-lint.log` | `421ab28a36e8cc6c60eddc475469215ca3d9d85bb0c3bd4564724b106e9b42dc` |
| `/tmp/pinjam-sidebar-build.log` | `c979f46e8cf8e104281aded61abbacd21e191865efeac0185b5abb67a2d289ec` |

## Contoh keterlacakan kasus

| Kasus | Bukti kode test | Bukti eksekusi saat ini |
|---|---|---|
| Home loading/error/retry/role redirects | [src/features/auth/__tests__/home-page.test.tsx](../../src/features/auth/__tests__/home-page.test.tsx), [src/lib/auth/__tests__/navigation.test.ts](../../src/lib/auth/__tests__/navigation.test.ts) | Termasuk suite frontend historis; tidak diulang |
| Sidebar root exact, nested dan role/mobile | [src/components/layout/__tests__/role-navigation.test.tsx](../../src/components/layout/__tests__/role-navigation.test.tsx) | T02 historis; visual KOMTING tetap belum diperiksa |
| QR read-only/revoked/expired/binding | [tests/be4/qr-token-read-only.test.ts](../../tests/be4/qr-token-read-only.test.ts), [tests/be4/late-pickup.test.ts](../../tests/be4/late-pickup.test.ts) | Kode tes tersedia; jangan beri PASS per kasus tanpa output kasus |
| Confirmed wajib, idempotency, kegagalan upload | [tests/be5/return-safety.test.ts](../../tests/be5/return-safety.test.ts), [tests/be5/return-and-inspection.test.ts](../../tests/be5/return-and-inspection.test.ts), [supabase/tests/run-return-idempotency-local.mjs](../../supabase/tests/run-return-idempotency-local.mjs) | T07 laporan historis; Storage live belum dibuktikan oleh unit test |
| Corrections reason/CAS/audit/role | [tests/admin/transaction-corrections.test.ts](../../tests/admin/transaction-corrections.test.ts), [supabase/tests/admin-corrections-regression.sql](../../supabase/tests/admin-corrections-regression.sql) | Backend tersedia, bukan bukti UI MOD-14 lulus |
| Jobs/dedup/checkpoint | [tests/be4/booking-expiry.test.ts](../../tests/be4/booking-expiry.test.ts), [tests/be4/reminders.test.ts](../../tests/be4/reminders.test.ts), [supabase/tests/reminder-regression.sql](../../supabase/tests/reminder-regression.sql) | Source dan laporan SQL; delivery email/job terjadwal belum diobservasi sekarang |

## Konflik laporan dan batas interpretasi

[UAT_FINAL_REPORT.md](../../UAT_FINAL_REPORT.md) mempunyai kalimat bahwa100% alur inti PASS dan angka lama247 frontend/107 backend. Namun [FRONTEND_E2E_TEST_REPORT.md](../../FRONTEND_E2E_TEST_REPORT.md) menjelaskan26 skenario berjalan dalam mock isolation dan live backend belum terverifikasi. [BACKEND_HANDOFF_PINJAM.md](../../BACKEND_HANDOFF_PINJAM.md) lebih lanjut menyatakan UAT return remote BLOCKED. Karena cakupan/waktu berbeda dan bukti mentah tidak lengkap, kalimat100% tersebut **tidak digunakan sebagai kesimpulan penelitian**. Gunakan register per kasus dengan tanggal, commit, mock/real, lingkungan, hasil dan artefak, bukan judul laporan.

Belum tersedia data response time, throughput, error rate lapangan, tingkat keberhasilan kamera, kepuasan pengguna, skor usability, jumlah responden, persetujuan etik, atau perbandingan dengan proses manual. Tidak ada angka hasil untuk metrik tersebut yang boleh ditulis (**NOT VERIFIED**).
