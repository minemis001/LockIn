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
- Surat peringatan PDF untuk nominal di atas batas tertentu (bawaan Rp1.000.000), dengan persetujuan "paham" dari kedua pihak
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

## Struktur folder

- `contracts/`: smart contract `LockIn.sol`
- `backend/`: server Express, skema database (`schema.sql`), data demo (`seed.js`), pembuat surat PDF (`surat.js`)
- `frontend/`: antarmuka Vite (`index.html`, `main.js`, `config.js`)
- `docs/`: tangkapan layar aplikasi dan kontrak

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

Prasyarat: Node.js, XAMPP (Apache dan MySQL/MariaDB aktif), ekstensi MetaMask di browser, dan saldo ETH Sepolia untuk akun MetaMask pengelola. Akun MetaMask pengelola harus akun admin kontrak (akun yang men-deploy `LockIn.sol`). Verifikasi juga memerlukan MetaMask pada jaringan Sepolia.

1. Database: buka phpMyAdmin, tab Import, pilih `backend/schema.sql`. Skema ini membuat database `lockin` dan semua tabelnya.
2. Backend: masuk ke folder `backend`, jalankan `npm install`.
3. Salin `backend/.env.example` menjadi `backend/.env`, lalu isi:
   - `DB_USER` dan `DB_PASS` sesuai XAMPP (bawaan: `root` dan kosong)
   - `JWT_SECRET` dengan teks acak yang panjang
   - `RPC_URL` dan `CONTRACT_ADDRESS` (alamat kontrak di atas)
   - `BATAS_PERINGATAN` (opsional)
   Backend tidak memerlukan private key.
4. Di folder `backend`, jalankan `npm run seed` untuk data demo, lalu `npm start`. Server berjalan di `http://localhost:3000`.
5. Frontend: masuk ke folder `frontend`, jalankan `npm install`, lalu `npm run dev`. Buka `http://localhost:5173`.
6. Di MetaMask, pilih jaringan Sepolia. Login sebagai Pengelola untuk mencatat hash; login sebagai Andi atau Budi untuk membuat dan menyetujui catatan.

Jika frontend dijalankan di alamat lain, ubah `API_URL` di `frontend/config.js` dan `origin` CORS di `backend/server.js`.

## Batasan

- LockIn hanya **mendeteksi** perubahan data. Ia tidak mencegah atau memulihkan perubahan.
- Hanya pengelola yang mengirim transaksi; pengguna biasa menyetujui catatan di aplikasi, bukan dengan tanda tangan wallet.
- Hanya admin yang dapat mencatat hash ke kontrak.
- Pengelola yang memegang akses database dan akun admin dapat mengubah data, membuat hash baru, dan mencatatnya lagi; jejaknya hanya waktu pencatatan dan hash lama di blockchain.
- LockIn adalah media pencatatan, bukan jaminan pembayaran dan bukan pengganti akta atau proses hukum.

## Dokumentasi

Tangkapan layar aplikasi dan kontrak ada di folder `docs/`.