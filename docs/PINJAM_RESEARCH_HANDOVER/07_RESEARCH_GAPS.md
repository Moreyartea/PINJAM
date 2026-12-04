# Kesenjangan bukti dan rencana pengumpulan data

Tanggal inventarisasi: **30 November 2026 (WIB)**. Tidak ada pengujian live atau transaksi Supabase yang dijalankan dalam inventarisasi ini.

**Provenance dan kepastian**

- **A / SOURCE**: source diperiksa pada branch aktif `fix/frontend-navigation-review`, commit `ce60a6dd352f8030b9aa46a0727424ca88b063d6`. Bukti implementasi, bukan bukti semua jalur berhasil dijalankan.
- **B / SOURCE**: source dibaca melalui ref lokal `integration/backend-final`, commit `8d1db7b1f41ad7abaa4ff0fec03620bab749156d`, tanpa checkout. Ref lokal `origin/integration/backend-final` menunjuk commit sama; tidak dilakukan pemeriksaan GitHub baru.
- **REQ**: kebutuhan/desain pada PRD atau kontrak; belum otomatis menjadi hasil pengujian.
- **LOG-HIST**: log eksekusi terdahulu masih tersedia dan ringkasannya diperiksa; bukan eksekusi ulang sekarang. Pengikatan log ke commit memerlukan provenance tambahan.
- **REPORTED**: laporan repository atau pernyataan pengguna; tidak setara hasil eksperimen yang diverifikasi ulang.
- **NOT VERIFIED / GAP**: bukti belum tersedia atau implementasi belum lengkap pada snapshot yang diperiksa.

Klaim berlaku pada snapshot yang disebutkan. Data pribadi, isi token/QR, URL bertanda tangan, dan kredensial tidak dimasukkan.

## Gap yang memengaruhi validitas klaim

| Prioritas | Gap dan bukti | Dampak terhadap klaim jurnal | Data/tindakan berikutnya |
|---|---|---|---|
| HIGH | A hanya001–024, B025–028; lihat [database](04_DATABASE_DOCUMENTATION.md) | Versi eksperimen tidak boleh mencampur fitur dari commit berbeda | Tetapkan satu commit integrasi final dan manifest source, lockfile, migrasi dan konfigurasi aman; belum dilakukan di tugas ini |
| HIGH | UI MOD-14 placeholder di [src/app/admin/corrections/page.tsx](../../src/app/admin/corrections/page.tsx) | Tidak sah menyatakan semua fitur ADMIN selesai | Tunggu konfirmasi tim, telaah commit UI, lalu tes context/POST/role/audit dengan izin |
| HIGH | UAT return remote belum selesai, [BACKEND_HANDOFF_PINJAM.md](../../BACKEND_HANDOFF_PINJAM.md) | Unit/mock PASS tidak membuktikan transaksi terintegrasi | UAT fixture khusus: booking→pickup→scan kedua→return→inspection/Storage/audit; persetujuan terpisah |
| HIGH | Belum ada protokol UAT menyeluruh, responden dan hasil per kasus yang lengkap | Tidak bisa menyimpulkan penerimaan pengguna atau keberhasilan seluruh sistem | Susun case sheet PRD, peran, expected/actual, artefak, reviewer anonim, tanggal/commit dan pembatasan |
| HIGH | Dual-scan fisik dan tatap muka belum diobservasi pada perangkat/aktor nyata | Keberhasilan QR/pertemuan fisik tidak dibuktikan mock | Observasi terkontrol dua scan QR yang sama, pemeriksaan STAFF dan konfirmasi; persetujuan/privasi |
| HIGH | Ingress/limiter B dan konfigurasi remote belum dibuktikan; [src/lib/rate-limit/vercel-ip.ts — snapshot B](https://github.com/Moreyartea/PINJAM/blob/8d1db7b1f41ad7abaa4ff0fec03620bab749156d/src/lib/rate-limit/vercel-ip.ts) | Tidak sah mengklaim semua endpoint production terlindungi | Review jalur ingress, target Supabase TESTING, policy/secret tersedia tanpa nilainya; tes429/503 berizin |
| HIGH | Scheduler/consumer/outbox historis belum dijamin tidak memproses data UAT | Potensi email tak diinginkan dan interferensi eksperimen | Clearance jendela UAT dan bukti status semua pemicu; jangan mengaktifkan job dalam inventarisasi |
| MEDIUM | Laporan “UAT final” berbeda cakupan dengan laporan mock dan handoff | Risiko mengutip persentase100% tanpa dasar | Pakai provenance per kasus; [register hasil](05_TEST_EVIDENCE.md) menggantikan agregat judul |
| MEDIUM | Raw log backend B tidak tersedia di lokasi historis yang diperiksa | Angka366 masih reported; reproduksibilitas terbatas | Jalankan ulang suite lokal pada commit final dengan izin kerja berikutnya, simpan exit code/report/hash; tanpa live side effects |
| MEDIUM | PRD COMPLETED vs API/SQL RETURNED | Ambiguitas istilah hasil | Dokumentasikan pemetaan loan selesai dan konfirmasikan glosarium tanpa mengubah kontrak di tugas ini |
| MEDIUM | UI/SOP mungkin berbeda antarbranch; file SQL ada bukan katalog live | Integrasi dan konfigurasi tidak sama dengan source | Kaitkan preflight/testing deployment dengan commit, history, RLS/ACL/bucket dan hasil yang benar-benar dibaca |
| MEDIUM | Belum ada pengukuran performa/usability/security lapangan | Tidak ada dasar angka respons, kepuasan atau peningkatan efisiensi | Protokol pengukuran disepakati terlebih dahulu; jangan mengarang jumlah peserta/threshold |
| MEDIUM | Belum ada data proses manual dan validasi kebutuhan di FMIPA UNIMED | Latar PRD bukan bukti frekuensi masalah lapangan | Wawancara/observasi berizin dan anonim; bedakan kebutuhan yang dilaporkan dengan temuan lapangan |
| LOW | Visual KOMTING/mobile/perangkat belum lengkap | Usability/responsivitas belum terbukti menyeluruh | Lengkapi [shot list](06_SCREENSHOT_PLAN.md), keyboard/aria-current, kamera dan viewport nyata |

Prioritas di tabel adalah **penilaian kesiapan bukti penelitian**, bukan temuan exploit atau bug baru yang sudah direproduksi. Bukti source dan histori dirinci di dokumen03–05.

## Desain pengumpulan berikutnya (usulan, bukan hasil)

- **Validasi fungsional:** satu baris per requirement/kasus, termasuk negatif/role/idempotency. Catat jumlah direncanakan, dieksekusi, PASS, FAIL, BLOCKED dan NOT TESTED secara terpisah. Denominator hanya kasus yang didefinisikan; hasil parsial tidak digeneralisasi.
- **Validasi transaksi:** rekam ID fixture privat, sebelum/sesudah yang tersanitasi, audit, retry identik/payload berbeda dan concurrency. Jangan menghapus audit untuk “membersihkan” penelitian.
- **Evaluasi pemakaian:** tetapkan peserta berdasarkan peran dan konteks studi, persetujuan, tugas, instrumen dan analisis sebelum merekrut. Repository belum menyediakan dasar jumlah sampel atau skor instrumen.
- **Performa jika menjadi tujuan penelitian:** tentukan endpoint, perangkat, jaringan, volume data, mode deployment, cold/warm run dan pengulangan. Laporkan distribusi/ketidakpastian, bukan mengasumsikan “real time” berarti batas milidetik tertentu.
- **Keamanan:** uji otorisasi, binding QR, revoked/expired, replay, file invalid dan redaksi dalam lingkungan yang diizinkan. Tidak mengklaim penetration test menyeluruh hanya dari guard/source.

## Batas sistem yang perlu dinyatakan

Ketergantungan internet/Auth/Storage/email, kualitas kamera, serta tindakan manual STAFF memengaruhi layanan. Waktu jatuh tempo tidak membuktikan unit telah kembali. Pengiriman outbox tidak sama dengan email diterima. Audit aplikasi tidak membuktikan ketahanan terhadap administrator platform. Atomisitas PostgreSQL tidak mencakup Storage. Belum ada pembuktian production readiness. Acuan: PRD §7/§11, [src/lib/loans/return-idempotency.ts](../../src/lib/loans/return-idempotency.ts), [src/lib/email/outbox-service.ts](../../src/lib/email/outbox-service.ts), [BACKEND_HANDOFF_PINJAM.md](../../BACKEND_HANDOFF_PINJAM.md) (**REQ/SOURCE/REPORTED**, sesuai objeknya).

## Urutan terpendek yang disarankan

Tetapkan snapshot eksperimen → konfirmasi integrasi MOD-14 dan B → bekukan manifest lingkungan → validasi lokal yang dapat direproduksi → izin fixture/jendela UAT → UAT lintas role dan perangkat → data pengguna/performa bila sesuai tujuan → kurasi artefak anonim → baru tulis hasil dan pembahasan. Tidak ada langkah eksekusi ini yang dilakukan oleh paket inventarisasi.
