# Checklist eksekusi UAT PINJAM — baseline 1 Desember 2026

Tanggal pembaruan: **1 Desember 2026 (WIB)**. Snapshot yang dirujuk: `integration/fullstack-mod14-review`, commit `1123ef5c690c9adee09d7e7a377ff4228dc1ffa2`. Tidak ada suite tes atau transaksi tambahan yang dijalankan saat dokumentasi ini.

**Kategori bukti:** SOURCE = implementasi/tes pada commit yang disebutkan; LOG-HIST = artefak eksekusi terdahulu yang kini dibaca; REPORTED-MANUAL = hasil observasi yang dilaporkan pengguna, bukan disaksikan ulang penyusun; SCREENSHOT = gambar yang benar-benar tersedia; NOT VERIFIED = bukti belum lengkap. PASS otomatis dan PASS manual adalah kategori terpisah.

## Penggunaan dan arti status

Checklist ini menyediakan hasil aktual, status, tanggal dan bukti untuk setiap kasus. **PASS** hanya untuk enam observasi MOD-14 yang dilaporkan pengguna; **FAIL** memerlukan kegagalan aktual dan belum ada yang dicatat pada UAT paket ini; **BLOCKED** berarti belum diuji manual/hasil belum tersedia karena gate tercantum, bukan bug aplikasi yang sudah direproduksi. Field tanggal `—` berarti belum dicatat, bukan tanggal1Desember2026. Tidak menyamakan tes otomatis PASS dengan manual PASS.

Tanggal laporan enam hasil manual adalah2026-12-01; tanggal/jam pelaksanaannya belum diberikan. Hasil rinci: [09_MOD14_TEST_RESULTS_20261201.md](09_MOD14_TEST_RESULTS_20261201.md). Tugas ini tidak mengotorisasi eksekusi checklist.

## Gate prasyarat

| Gate | Hambatan yang harus ditutup |
|---|---|
| G1 | Menunggu fixture, jadwal dan persetujuan transaksi UAT terisolasi untuk kasus tambahan; bukan izin dari tugas dokumentasi ini. |
| G2 | Sesi/aktor dan hasil UAT lintas role pada snapshot ini belum didokumentasikan lengkap; tidak melakukan login otomatis. |
| G3 | Perangkat kamera/keyboard/mobile, observer dan prosedur pengambilan bukti belum dicatat. |
| G4 | Fixture loan, foto sintetis dan verifikasi Storage/inspection berizin belum lengkap. |
| G5 | Tidak ada screenshot di workspace; menunggu lampiran asli dan redaksi. |
| G6 | Akses Cloudflare belum terverifikasi akibat pemeriksaan autentikasi sebelumnya; Worker/domain/ingress UAT belum dapat dibuktikan. |
| G7 | Detail audit lengkap dan pemetaan fixture/bukti belum disampaikan; tidak mengulang query database sekarang. |
| G8 | Pengujian job/failure injection/concurrency membutuhkan lingkungan/jendela khusus dan izin; counter limiter sendiri menulis database. |
| G9 | Protokol pengukuran, sampel/run dan data mentah performa belum tersedia. |

## Hasil manual MOD-14 yang sudah dilaporkan

| ID | Skenario | Hasil yang diharapkan | Hasil aktual | PASS/FAIL/BLOCKED | Tanggal eksekusi | Referensi bukti |
|---|---|---|---|---|---|---|
| M14-01 | Pencarian UUID loan | Backend context berhasil dimuat untuk loan yang dipilih. | Pencarian UUID loan berhasil. | PASS (REPORTED-MANUAL) | Belum diberikan; laporan2026-12-01 | Laporan pengguna M14-01 pada dokumen09; screenshot menunggu |
| M14-02 | Eligibility field | UI menampilkan eligibility berdasarkan context backend. | Backend mengembalikan eligibility field koreksi. | PASS (REPORTED-MANUAL) | Belum diberikan; laporan2026-12-01 | Laporan pengguna M14-02 pada dokumen09; screenshot menunggu |
| M14-03 | Simpan koreksi catatan inspeksi | Catatan inspeksi dikoreksi melalui UI. | Koreksi catatan inspeksi berhasil disimpan. | PASS (REPORTED-MANUAL) | Belum diberikan; laporan2026-12-01 | Laporan pengguna M14-03 pada dokumen09; screenshot menunggu |
| M14-04 | Audit koreksi | Aksi TRANSACTION_CORRECTED terlihat pada audit log. | Audit log TRANSACTION_CORRECTED berhasil ditampilkan. | PASS (REPORTED-MANUAL) | Belum diberikan; laporan2026-12-01 | Laporan pengguna M14-04 pada dokumen09; screenshot menunggu |
| M14-05 | Persistensi sesudah pemuatan ulang | Catatan baru tetap terlihat setelah reload. | Nilai baru tetap muncul setelah pemuatan ulang. | PASS (REPORTED-MANUAL) | Belum diberikan; laporan2026-12-01 | Laporan pengguna M14-05 pada dokumen09; screenshot menunggu |
| M14-06 | Invarian status loan | Loan tetap RETURNED setelah koreksi metadata. | Status loan tetap RETURNED. | PASS (REPORTED-MANUAL) | Belum diberikan; laporan2026-12-01 | Laporan pengguna M14-06 pada dokumen09; screenshot menunggu |

## Registrasi KOMTING

| ID | Aktor | Skenario / langkah inti | Hasil yang diharapkan | Hasil aktual | PASS/FAIL/BLOCKED | Tanggal eksekusi | Referensi bukti / gate |
|---|---|---|---|---|---|---|---|
| REG-01 | Calon KOMTING | Signup pengguna baru | Identitas dibuat melalui alur resmi; role tidak dapat ditingkatkan dari klien. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G2; artefak belum tersedia, rencana evidence `REG-01` |
| REG-02 | Calon KOMTING | Email belum diverifikasi dan verifikasi valid | Akses/pengajuan mengikuti status verifikasi; tautan valid ditangani sesuai aplikasi. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G2; artefak belum tersedia, rencana evidence `REG-02` |
| REG-03 | Calon KOMTING | Profil calon dan pengajuan kelas aktif | Profil calon dan pengajuan terbentuk tanpa memperoleh assignment aktif otomatis. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G2; artefak belum tersedia, rencana evidence `REG-03` |
| REG-04 | Calon KOMTING | Kelas nonaktif dan field/dokumen invalid | Input ditolak sesuai kontrak; tidak ada pengajuan parsial. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `REG-04` |
| REG-05 | Calon KOMTING | Pengajuan duplikat dan retry | Duplikasi ditolak/direplay sesuai kontrak, tidak membuat penugasan ganda. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `REG-05` |
| REG-06 | Calon KOMTING | Status menunggu/ditolak dan percobaan booking | Pengguna belum berhak tidak dapat melewati guard booking aktif. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G2; artefak belum tersedia, rencana evidence `REG-06` |

## Persetujuan akun/assignment ADMIN

| ID | Aktor | Skenario / langkah inti | Hasil yang diharapkan | Hasil aktual | PASS/FAIL/BLOCKED | Tanggal eksekusi | Referensi bukti / gate |
|---|---|---|---|---|---|---|---|
| APP-01 | ADMIN | Approve pengajuan valid | Status/assignment aktif konsisten dan audit tercatat. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G2; artefak belum tersedia, rencana evidence `APP-01` |
| APP-02 | ADMIN | Reject dengan alasan | Status penolakan dan alasan tersimpan; tidak ada assignment aktif baru. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `APP-02` |
| APP-03 | ADMIN | Replacement dan histori | Tidak ada dua assignment aktif per kelas/pengguna; histori lama tetap. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `APP-03` |
| APP-04 | ADMIN | Deaktivasi dengan booking belum pickup | Booking terdampak dibatalkan sesuai aturan; loan aktif tidak dilepas otomatis. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `APP-04` |
| APP-05 | STAFF/KOMTING | Percobaan approval tanpa hak | Ditolak tanpa perubahan pengajuan atau assignment. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G2; artefak belum tersedia, rencana evidence `APP-05` |

## Login dan akses per role

| ID | Aktor | Skenario / langkah inti | Hasil yang diharapkan | Hasil aktual | PASS/FAIL/BLOCKED | Tanggal eksekusi | Referensi bukti / gate |
|---|---|---|---|---|---|---|---|
| AUTH-01 | ADMIN | Login dan redirect dashboard ADMIN | Sesi dan profil role benar; dashboard ADMIN dapat diakses. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G2; artefak belum tersedia, rencana evidence `AUTH-01` |
| AUTH-02 | STAFF | Login dan redirect STAFF | Sesi STAFF aktif sesuai identitas Auth; akses sesuai role. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G2; artefak belum tersedia, rencana evidence `AUTH-02` |
| AUTH-03 | KOMTING aktif | Login dan redirect KOMTING | Akses operasional memerlukan akun dan assignment aktif. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G2; artefak belum tersedia, rencana evidence `AUTH-03` |
| AUTH-04 | KOMTING pending | Login calon menunggu | Redirect/status pengajuan tepat; tidak memperoleh akses booking aktif. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G2; artefak belum tersedia, rencana evidence `AUTH-04` |
| AUTH-05 | Anonim/role salah | Deep link lintas role, sesi expired dan logout | 401/403 atau redirect sesuai guard; konten tidak terotorisasi tidak tampil. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G2; artefak belum tersedia, rencana evidence `AUTH-05` |
| AUTH-06 | Semua role | Loading/error jaringan dan retry | Tidak ada redirect salah saat bootstrap; retry tersedia; navigasi desktop/mobile tepat. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G2,G3; artefak belum tersedia, rencana evidence `AUTH-06` |

## Booking proyektor

| ID | Aktor | Skenario / langkah inti | Hasil yang diharapkan | Hasil aktual | PASS/FAIL/BLOCKED | Tanggal eksekusi | Referensi bukti / gate |
|---|---|---|---|---|---|---|---|
| BKG-01 | KOMTING aktif | Booking hari ini/besok | Tanggal/jam/kelas/unit sah, snapshot dan QR terbentuk sesuai kontrak. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G2; artefak belum tersedia, rencana evidence `BKG-01` |
| BKG-02 | KOMTING aktif | Konflik unit dan booking serentak | Tidak ada alokasi bertabrakan; pihak yang gagal menerima konflik. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `BKG-02` |
| BKG-03 | KOMTING aktif | Booking/loan aktif kedua | Pembatasan transaksi aktif ditegakkan. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `BKG-03` |
| BKG-04 | KOMTING aktif | Tanggal lampau/di luar jadwal/jam | Permintaan invalid ditolak sebelum mutasi. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `BKG-04` |
| BKG-05 | KOMTING aktif | Cancel sebelum pickup dan retry | Status/QR/audit konsisten; tidak ada perubahan ganda. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `BKG-05` |
| BKG-06 | KOMTING/STAFF | Unit masih BORROWED melewati estimasi | Waktu estimasi tidak membuat unit tersedia atau auto-return. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `BKG-06` |

## Dual-scan QR dan tatap muka

| ID | Aktor | Skenario / langkah inti | Hasil yang diharapkan | Hasil aktual | PASS/FAIL/BLOCKED | Tanggal eksekusi | Referensi bukti / gate |
|---|---|---|---|---|---|---|---|
| QR-01 | STAFF | Scan PICKUP valid | Validasi server berhasil; scan saja belum mengubah booking/loan/unit. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G3; artefak belum tersedia, rencana evidence `QR-01` |
| QR-02 | STAFF | Scan RETURN pada QR yang sama | Binding QR booking/loan terjaga pada scan kedua. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G3; artefak belum tersedia, rencana evidence `QR-02` |
| QR-03 | Observer/STAFF | Verifikasi tatap muka sebelum konfirmasi | Observasi langsung petugas dibedakan dari sekadar field confirmed. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G3; artefak belum tersedia, rencana evidence `QR-03` |
| QR-04 | STAFF | QR salah binding/tidak valid/revoked | Ditolak; tidak ada pickup atau return tidak sah. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G3; artefak belum tersedia, rencana evidence `QR-04` |
| QR-05 | STAFF/ADMIN | Expiry pickup dan jalur late pickup | Tidak ada bypass expiry umum; pengecualian memakai otorisasi ADMIN dan audit. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G3; artefak belum tersedia, rencana evidence `QR-05` |
| QR-06 | STAFF | Perangkat kamera, cahaya dan kegagalan scan | Hasil percobaan dicatat nyata dengan denominator; tidak mengarang tingkat sukses. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G3; artefak belum tersedia, rencana evidence `QR-06` |

## Pickup dan return

| ID | Aktor | Skenario / langkah inti | Hasil yang diharapkan | Hasil aktual | PASS/FAIL/BLOCKED | Tanggal eksekusi | Referensi bukti / gate |
|---|---|---|---|---|---|---|---|
| PICK-01 | STAFF/ADMIN | Pickup tanpa konfirmasi eksplisit | Ditolak sebelum perubahan serah-terima. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `PICK-01` |
| PICK-02 | STAFF/ADMIN | Pickup valid dan perwakilan bila berlaku | Booking FULFILLED, loan ACTIVE, unit BORROWED; penerima dan audit konsisten. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G3; artefak belum tersedia, rencana evidence `PICK-02` |
| PICK-03 | STAFF/ADMIN | Pickup ganda/concurrency | Hanya satu loan/pickup; replay mengikuti kontrak. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `PICK-03` |
| RET-01 | STAFF/ADMIN | Return tanpa confirmed=true | Ditolak sebelum mutasi dan upload. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `RET-01` |
| RET-02 | STAFF/ADMIN | Return normal | Loan RETURNED, inspeksi tercatat dan unit sesuai disposition; audit konsisten. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G4; artefak belum tersedia, rencana evidence `RET-02` |
| RET-03 | STAFF/ADMIN | Replay payload/key identik | Tidak ada return, inspection, audit atau objek Storage tambahan. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G4; artefak belum tersedia, rencana evidence `RET-03` |
| RET-04 | STAFF/ADMIN | Payload berbeda dengan key sama | Ditolak konsisten tanpa perubahan tambahan. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `RET-04` |
| RET-05 | STAFF/ADMIN | Request return bersamaan | Tidak menghasilkan dua pengembalian atau histori ganda. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G4; artefak belum tersedia, rencana evidence `RET-05` |
| RET-06 | STAFF/ADMIN | Upload gagal/timeout/hasil ambigu | Tidak ada retry key baru otomatis; rekonsiliasi berizin menjaga histori/evidence. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G4,G8; artefak belum tersedia, rencana evidence `RET-06` |

## Inspeksi pengembalian

| ID | Aktor | Skenario / langkah inti | Hasil yang diharapkan | Hasil aktual | PASS/FAIL/BLOCKED | Tanggal eksekusi | Referensi bukti / gate |
|---|---|---|---|---|---|---|---|
| INSP-01 | STAFF | NORMAL dan aksesori COMPLETE | Nilai inspeksi, waktu dan disposition tercatat sesuai kontrak. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G4; artefak belum tersedia, rencana evidence `INSP-01` |
| INSP-02 | STAFF | DAMAGED tanpa/dengan foto sintetis | Foto diwajibkan dan tervalidasi; objek privat dengan akses terbatas. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G4; artefak belum tersedia, rencana evidence `INSP-02` |
| INSP-03 | STAFF | Aksesori INCOMPLETE | Validasi bukti dan catatan mengikuti kontrak; tidak ada denda otomatis. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G4; artefak belum tersedia, rencana evidence `INSP-03` |
| INSP-04 | STAFF | Return dengan disposition MAINTENANCE | Loan ditutup, histori inspeksi/maintenance dan booking terdampak konsisten. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G4; artefak belum tersedia, rencana evidence `INSP-04` |

## Maintenance

| ID | Aktor | Skenario / langkah inti | Hasil yang diharapkan | Hasil aktual | PASS/FAIL/BLOCKED | Tanggal eksekusi | Referensi bukti / gate |
|---|---|---|---|---|---|---|---|
| MAINT-01 | STAFF/ADMIN | Start/complete maintenance unit khusus | Status unit dan record maintenance konsisten/atomik. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `MAINT-01` |
| MAINT-02 | STAFF/ADMIN | Booking mendatang terdampak | Hanya booking terdampak dibatalkan, QR dicabut, outbox/audit sesuai aturan. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G8; artefak belum tersedia, rencana evidence `MAINT-02` |
| MAINT-03 | STAFF/ADMIN | Booking FULFILLED dan QR return | Tidak merusak loan aktif atau hak pengembalian. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `MAINT-03` |
| MAINT-04 | Lingkungan terisolasi | Kegagalan audit/outbox dan concurrency | Rollback/konsistensi dibuktikan tanpa injeksi kegagalan pada shared TESTING. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G8; artefak belum tersedia, rencana evidence `MAINT-04` |

## Koreksi transaksi — manual tambahan

| ID | Aktor | Skenario / langkah inti | Hasil yang diharapkan | Hasil aktual | PASS/FAIL/BLOCKED | Tanggal eksekusi | Referensi bukti / gate |
|---|---|---|---|---|---|---|---|
| M14-07 | ADMIN | Koreksi representative_name | Hanya ketika eligibility pickup perwakilan terpenuhi; nilai/audit sesuai. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `M14-07` |
| M14-08 | ADMIN | Koreksi return_representative_name | Hanya ketika return perwakilan dan eligibility terpenuhi. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `M14-08` |
| M14-09 | ADMIN | Field tidak eligible/di luar allowlist | UI/backend menolak tanpa perubahan data. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `M14-09` |
| M14-10 | ADMIN | UUID, reason, nilai kosong/panjang dan no-change | Validasi kontrak dan error tampil; request invalid tidak menjadi koreksi. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `M14-10` |
| M14-11 | ADMIN | expected_value stale dan409 | Tidak ada POST ulang otomatis; muat ulang context sebelum tindakan baru. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `M14-11` |
| M14-12 | ADMIN | Replay identik/payload berbeda/expired key | Replay sesuai kontrak; key/payload konflik ditolak. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `M14-12` |
| M14-13 | ADMIN | Double submit dan concurrency | Tidak ada audit/koreksi ganda tanpa tindakan pengguna yang sah. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1; artefak belum tersedia, rencana evidence `M14-13` |
| M14-14 | ADMIN | Error/timeout dan hasil ambigu | Payload/key dipertahankan, GET rekonsiliasi dan replay hanya secara eksplisit. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G8; artefak belum tersedia, rencana evidence `M14-14` |
| M14-15 | Anonim/STAFF/KOMTING | Akses tanpa ADMIN ACTIVE | 401/403 sesuai kontrak tanpa mutasi. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G2; artefak belum tersedia, rencana evidence `M14-15` |
| M14-16 | ADMIN | Batal dialog, keyboard dan refresh gagal | Batal tidak mengirim POST; label/fokus jelas; sukses POST tidak diulang saat GET gagal. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G1,G3; artefak belum tersedia, rencana evidence `M14-16` |

## Audit log

| ID | Aktor | Skenario / langkah inti | Hasil yang diharapkan | Hasil aktual | PASS/FAIL/BLOCKED | Tanggal eksekusi | Referensi bukti / gate |
|---|---|---|---|---|---|---|---|
| AUD-01 | ADMIN | Detail koreksi lengkap | Periksa actor, role, reason, timestamp dan before/after; aksi tampil saja belum cukup. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G2,G7; artefak belum tersedia, rencana evidence `AUD-01` |
| AUD-02 | ADMIN | Filter/list/detail dan histori audit lama | Filter/pagination sesuai data dan audit asli tidak diubah oleh koreksi. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G2,G7; artefak belum tersedia, rencana evidence `AUD-02` |
| AUD-03 | STAFF/KOMTING | Akses audit ADMIN tanpa izin | Akses ditolak tanpa membocorkan data. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G2; artefak belum tersedia, rencana evidence `AUD-03` |
| AUD-04 | Lingkungan terisolasi | Rollback audit dan invarian lintas entitas | Tidak ada perubahan parsial pada kegagalan; booking/unit/QR/lifecycle sesuai kontrak. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G8; artefak belum tersedia, rencana evidence `AUD-04` |

## Operasional dan penelitian pelengkap

| ID | Aktor | Skenario / langkah inti | Hasil yang diharapkan | Hasil aktual | PASS/FAIL/BLOCKED | Tanggal eksekusi | Referensi bukti / gate |
|---|---|---|---|---|---|---|---|
| OPS-01 | Operator UAT | Expiry, midnight NEEDS_ADMIN dan reminder dedup | Job tidak menimpa FULFILLED, tidak membatalkan tanpa bukti tengah malam, reminder tidak berulang/denda otomatis. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G8; artefak belum tersedia, rencana evidence `OPS-01` |
| OPS-02 | Operator UAT | Worker Cloudflare TESTING dan ingress limiter | Target/domain/ingress nyata terverifikasi, tanpa menyentuh production atau memproses antrean tanpa izin. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G6,G8; artefak belum tersedia, rencana evidence `OPS-02` |
| PERF-01 | Peneliti | Pengukuran performa terencana | Metrik, endpoint, kondisi, pengulangan dan dataset ditetapkan sebelum pengukuran; belum ada angka hasil. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G9; artefak belum tersedia, rencana evidence `PERF-01` |
| VIS-01 | Peneliti | Screenshot/redaksi dan metadata | Gambar asli tersedia, anonim dan ditautkan ke kasus/tanggal/SHA; placeholder bukan bukti. | Belum diuji manual atau hasil belum tersedia pada snapshot ini | BLOCKED | — | Gate G5; artefak belum tersedia, rencana evidence `VIS-01` |

## Penutupan tiap kasus

- [ ] Tetapkan tanggal/jam aktual, SHA, lingkungan mock/real, aktor/observer berkode anonim dan referensi izin sebelum menjalankan kasus.
- [ ] Catat langkah, expected vs actual, hasil HTTP/UI, penyimpangan dan artefak dengan checksum/redaksi; jangan isi actual dari expected.
- [ ] Untuk mutasi, rekam sebelum/sesudah dan audit/Storage yang relevan; jangan menggunakan baseline tim atau menghapus histori untuk cleanup.
- [ ] Setelah eksekusi, ubah status hanya jika bukti tersedia. Isi alasan jika FAIL/BLOCKED dan jangan menghilangkannya dari denominator.
- [ ] Simpan identitas fixture dan bukti asli privat terpisah dari ZIP publik; data jurnal memakai pseudonim.

Jumlah baris rencana ini bukan hasil eksperimen. Enam PASS yang dilaporkan dapat berasal dari satu alur; tidak boleh ditulis sebagai enam transaksi independen atau persentase kelulusan seluruh sistem. Daftar pada paket lama tetap merupakan arsip; dokumen ini menjadi lembar eksekusi tambahan untuk snapshot terbaru.
