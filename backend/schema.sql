-- LockIn: Agree, Record, Verify
-- Skema MySQL/MariaDB (XAMPP). Impor lewat phpMyAdmin -> tab Import.

CREATE DATABASE IF NOT EXISTS lockin
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE lockin;

-- Hapus urut terbalik agar aman diimpor ulang (data hilang!)
DROP TABLE IF EXISTS activity_logs;
DROP TABLE IF EXISTS approvals;
DROP TABLE IF EXISTS records;
DROP TABLE IF EXISTS users;

-- 1. USERS
CREATE TABLE users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nama          VARCHAR(100) NOT NULL,
  email         VARCHAR(150) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,          -- bcrypt, bukan password asli
  wallet        CHAR(42) NULL,                  -- alamat MetaMask (opsional)
  role          ENUM('user','pengelola') NOT NULL DEFAULT 'user',
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB;

-- 2. RECORDS (catatan hutang)
-- data (JSON) berisi: {"pemberi_id":1,"penerima_id":2,"nominal":"500000.00",
--   "jatuh_tempo":"2026-12-31","keterangan":"..."}
CREATE TABLE records (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  jenis       ENUM('hutang') NOT NULL DEFAULT 'hutang',
  pembuat_id  INT UNSIGNED NOT NULL,            -- pihak yang membuat
  pihak_id    INT UNSIGNED NOT NULL,            -- pihak lawan yang menyetujui
  data        JSON NOT NULL,
  status      ENUM('draf','menunggu','disetujui','tercatat','ditolak','selesai','menunggu_selesai','selesai_disetujui')
              NOT NULL DEFAULT 'draf',
  salt        CHAR(32) NULL,                    -- dibuat saat disetujui
  hash        CHAR(66) NULL,                    -- 0x + 64 hex (SHA-256)
  tx_hash     CHAR(66) NULL,                    -- hash transaksi Sepolia
  waktu_chain DATETIME NULL,                    -- waktu dari kontrak
  peringatan  TINYINT(1) NOT NULL DEFAULT 0,    -- 1 jika nominal >= BATAS_PERINGATAN saat dibuat
  selesai_at  DATETIME NULL,                    -- kapan ditandai selesai
  selesai_diminta_oleh INT UNSIGNED NULL,       -- user yang mengajukan selesai
  selesai_ts  BIGINT UNSIGNED NULL,             -- waktu persetujuan selesai (detik Unix, ikut di-hash)
  salt_selesai CHAR(32) NULL,
  hash_selesai CHAR(66) NULL,                   -- hash penyelesaian
  tx_selesai  CHAR(66) NULL,                    -- transaksi Sepolia hash penyelesaian
  waktu_selesai_chain DATETIME NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
              ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_records_hash (hash),
  UNIQUE KEY uq_records_hash_selesai (hash_selesai),
  KEY idx_records_pembuat (pembuat_id),
  KEY idx_records_pihak (pihak_id),
  KEY idx_records_status (status),
  CONSTRAINT fk_records_pembuat FOREIGN KEY (pembuat_id) REFERENCES users(id),
  CONSTRAINT fk_records_pihak   FOREIGN KEY (pihak_id)   REFERENCES users(id),
  CONSTRAINT chk_records_beda   CHECK (pembuat_id <> pihak_id)
) ENGINE=InnoDB;

-- 3. APPROVALS
CREATE TABLE approvals (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  record_id  INT UNSIGNED NOT NULL,
  user_id    INT UNSIGNED NOT NULL,
  keputusan  ENUM('menunggu','setuju','tolak') NOT NULL DEFAULT 'menunggu',
  alasan     VARCHAR(255) NULL,                 -- opsional saat menolak
  waktu      DATETIME NULL,                     -- kapan memutuskan
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_approval (record_id, user_id),
  CONSTRAINT fk_appr_record FOREIGN KEY (record_id) REFERENCES records(id) ON DELETE CASCADE,
  CONSTRAINT fk_appr_user   FOREIGN KEY (user_id)   REFERENCES users(id)
) ENGINE=InnoDB;

-- 4. ACTIVITY_LOGS
CREATE TABLE activity_logs (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NULL,
  record_id  INT UNSIGNED NULL,
  aksi       VARCHAR(50) NOT NULL,              -- login, buat, kirim, setuju, tolak, catat, verifikasi
  detail     VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_log_record (record_id),
  KEY idx_log_user (user_id),
  CONSTRAINT fk_log_user   FOREIGN KEY (user_id)   REFERENCES users(id)   ON DELETE SET NULL,
  CONSTRAINT fk_log_record FOREIGN KEY (record_id) REFERENCES records(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Data fiktif: password diisi lewat backend (bcrypt), jangan isi manual di sini.
-- Akun pengelola dan user demo (Andi, Budi) dibuat lewat seed script backend.
