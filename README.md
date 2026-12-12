# LockIn: Agree, Record, Verify

LockIn adalah wadah untuk menyimpan riwayat catatan perjanjian antara dua pihak. Tujuannya mengurangi risiko manipulasi data: setiap catatan yang sudah disetujui kedua pihak diberi sidik jari digital (hash) yang dicatat di blockchain, sehingga perubahan diam-diam pada catatan dapat terdeteksi.

Rencana jangka panjangnya mencakup berbagai jenis perjanjian. Saat ini baru **catatan hutang piutang** yang tersedia.

## Cara kerja

1. **Buat.** Satu pihak membuat catatan hutang (pemberi, penerima, nominal, jatuh tempo, keterangan). Status: menunggu.
2. **Setuju atau tolak.** Pihak lawan menyetujui atau menolak. Saat disetujui, sistem membuat hash SHA-256 dari isi catatan ditambah salt acak.
3. **Catat.** Pengelola mencatat hash ke smart contract di jaringan Sepolia dengan menandatangani transaksi di MetaMask. Status: tercatat.
4. **Penyelesaian.** Kedua pihak menyetujui bahwa hutang selesai. Hash penyelesaian dibuat dengan cara yang sama.
5. **Verifikasi.** Sistem menghitung ulang hash dari data di database, lalu mencocokkannya dengan hash di database dan di blockchain. Blockchain dibaca langsung oleh frontend.

Hanya hash yang disimpan di blockchain. Data lengkap catatan tetap di database.

## Fitur

- Pencatatan hutang dua pihak dengan persetujuan kedua belah pihak
- Hash SHA-256 dengan salt, dicatat di Sepolia
- Verifikasi catatan terhadap database dan blockchain
- Penyelesaian hutang yang juga harus disetujui kedua pihak
- Surat peringatan PDF untuk nominal di atas batas tertentu (bawaan Rp5.000.000), dengan persetujuan "paham" dari kedua pihak
- Riwayat aktivitas
- Hak akses: pengguna hanya dapat melihat catatannya sendiri
- Dua peran: pengguna dan pengelola
- Autentikasi JWT dan penyimpanan kata sandi dengan bcrypt

## Teknologi

| Bagian | Teknologi |
| --- | --- |
| Frontend | Vite, ethers v6, MetaMask |
| Backend | Node.js, Express, JWT, bcrypt, pdfkit |
| Database | MySQL / MariaDB (XAMPP) |
| Smart contract | Solidity ^0.8.26, jaringan Sepolia |

Alamat kontrak di Sepolia: `0x7CC7FdC040162415EB8076c069C0b177188E75B0`

## Smart contract

`contracts/LockIn.sol` menyimpan pemetaan hash ke waktu pencatatan dan jumlah catatan.

- `catat(hash)`: hanya admin; menolak hash kosong dan hash yang sudah pernah dicatat
- `verifikasi(hash)`: fungsi baca; mengembalikan waktu pencatatan hash
- `gantiAdmin(alamat)`: mengganti admin
- Event: `Dicatat`, `AdminDiganti`

Tabel database: `users`, `records`, `approvals`, `activity_logs` (lihat `schema.sql`).

## Akun demo

Setelah menjalankan `seed.js`:

| Akun | Peran | Kata sandi |
| --- | --- | --- |
| Andi | Pengguna | demo1234 |
| Budi | Pengguna | demo1234 |
| Pengelola | Pengelola | demo1234 |

## Menjalankan

Prasyarat: Node.js, XAMPP (MySQL/MariaDB), ekstensi MetaMask, dan saldo ETH Sepolia untuk akun MetaMask pengelola (harus akun admin kontrak). Verifikasi juga memerlukan MetaMask pada jaringan Sepolia.

1. Buat database dan impor `schema.sql`, lalu jalankan `node seed.js` untuk data demo.
2. Buat file `.env` di backend, isi koneksi database, rahasia JWT, alamat kontrak, dan `BATAS_PERINGATAN` (opsional).
3. Jalankan backend: `node server.js`.
4. Di folder `frontend`: `npm install`, lalu `npm run dev`.

## Batasan

- LockIn hanya **mendeteksi** perubahan data. Ia tidak mencegah atau memulihkan perubahan.
- Hanya pengelola yang mengirim transaksi; pengguna biasa menyetujui catatan di aplikasi, bukan dengan tanda tangan wallet.
- Hanya admin yang dapat mencatat hash ke kontrak.
- LockIn adalah media pencatatan, bukan jaminan pembayaran dan bukan pengganti akta atau proses hukum.

## Dokumentasi

Tangkapan layar aplikasi dan kontrak ada di folder `docs/`.
