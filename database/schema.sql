-- Schema Database: parkir_ukk
-- Sistem Parkir UKK

CREATE DATABASE IF NOT EXISTS parkir_ukk;
USE parkir_ukk;

-- ============================================================
-- tb_user
-- ============================================================
CREATE TABLE tb_user (
  id_user      INT(11) AUTO_INCREMENT PRIMARY KEY,
  nama_lengkap VARCHAR(50) NOT NULL,
  username     VARCHAR(50) NOT NULL UNIQUE,   -- input maks 50 karakter
  password     VARCHAR(100) NOT NULL,          -- hash bcrypt (input maks 100 karakter)
  role         ENUM('admin','petugas','owner','') NOT NULL DEFAULT 'petugas',
  status_aktif TINYINT(1) NOT NULL DEFAULT 1, -- 1=aktif, 0=nonaktif
  id_area      INT(11) NULL                   -- hanya untuk role petugas
);

-- ============================================================
-- tb_area_parkir
-- ============================================================
CREATE TABLE tb_area_parkir (
  id_area   INT(11) AUTO_INCREMENT PRIMARY KEY,
  nama_area VARCHAR(50) NOT NULL,
  kapasitas INT(5) NOT NULL CHECK (kapasitas >= 1),
  terisi    INT(5) NOT NULL DEFAULT 0
);

-- ============================================================
-- tb_tarif
-- ============================================================
CREATE TABLE tb_tarif (
  id_tarif        INT(11) AUTO_INCREMENT PRIMARY KEY,
  jenis_kendaraan ENUM('motor','mobil','lainnya','') NOT NULL UNIQUE,
  tarif_per_jam   DECIMAL(10,0) NOT NULL DEFAULT 0
);

-- ============================================================
-- tb_kendaraan
-- ============================================================
CREATE TABLE tb_kendaraan (
  id_kendaraan    INT(11) AUTO_INCREMENT PRIMARY KEY,
  plat_nomor      VARCHAR(15) NOT NULL UNIQUE,
  jenis_kendaraan ENUM('motor','mobil','lainnya','') NOT NULL,
  warna           VARCHAR(20),
  pemilik         VARCHAR(100),
  id_user         INT(11) NULL,  -- opsional: mencatat siapa yang mendaftarkan (audit trail)
  FOREIGN KEY (id_user) REFERENCES tb_user(id_user) ON DELETE SET NULL
);

-- ============================================================
-- tb_transaksi
-- ============================================================
CREATE TABLE tb_transaksi (
  id_parkir    INT(11) AUTO_INCREMENT PRIMARY KEY,
  id_kendaraan INT(11) NOT NULL,
  waktu_masuk  DATETIME NOT NULL,
  waktu_keluar DATETIME NULL,
  id_tarif     INT(11) NOT NULL,
  durasi_jam   INT(5) NULL,
  biaya_total  DECIMAL(10,0) NOT NULL DEFAULT 0,
  status       ENUM('masuk','keluar','') NOT NULL DEFAULT 'masuk',
  id_user      INT(11) NOT NULL,              -- petugas yang mencatat
  id_area      INT(11) NOT NULL,
  -- kolom tambahan untuk kebutuhan aplikasi
  metode_pembayaran ENUM('tunai','non-tunai','') NOT NULL DEFAULT 'tunai',
  order_id     VARCHAR(100) NULL,             -- untuk pembayaran non-tunai (midtrans)
  uang_diterima DECIMAL(10,0) NULL,           -- hanya untuk pembayaran tunai
  FOREIGN KEY (id_kendaraan) REFERENCES tb_kendaraan(id_kendaraan),
  FOREIGN KEY (id_tarif)     REFERENCES tb_tarif(id_tarif),
  FOREIGN KEY (id_user)      REFERENCES tb_user(id_user),
  FOREIGN KEY (id_area)      REFERENCES tb_area_parkir(id_area)
);

-- ============================================================
-- tb_log_aktivitas
-- ============================================================
CREATE TABLE tb_log_aktivitas (
  id_log          INT(11) AUTO_INCREMENT PRIMARY KEY,
  id_user         INT(11) NOT NULL,
  aktivitas       VARCHAR(100) NOT NULL,
  waktu_aktivitas DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (id_user) REFERENCES tb_user(id_user)
);

-- FK tb_user.id_area → tb_area_parkir (ditambah setelah kedua tabel dibuat)
ALTER TABLE tb_user
  ADD CONSTRAINT fk_user_area
  FOREIGN KEY (id_area) REFERENCES tb_area_parkir(id_area) ON DELETE SET NULL;

-- ============================================================
-- Seed: Area parkir
-- ============================================================
INSERT INTO tb_area_parkir (nama_area, kapasitas, terisi) VALUES
('Lantai 1 - Depan', 50, 0),
('Lantai 1 - Belakang', 30, 0);

-- ============================================================
-- Seed: Tarif parkir
-- ============================================================
INSERT INTO tb_tarif (jenis_kendaraan, tarif_per_jam) VALUES
('motor',   2000),
('mobil',   5000),
('lainnya', 3000);

-- ============================================================
-- Seed: Users
-- Password: admin123, petugas123, owner123 (bcrypt hash)
-- ============================================================
INSERT INTO tb_user (nama_lengkap, username, password, role, status_aktif, id_area) VALUES
('Administrator',  'admin',   '$2b$10$Xh9xwqELHwWEhnM7z0ISfeZglN/yxIUYquWVOzc3wDoI3hJW3sRBS', 'admin',   1, NULL),
('Petugas Parkir', 'petugas', '$2b$10$K9fj9PMdPmxKBHzZCJF7zOC5YeFTqtF2epSvYZKQCG37d1G7wO7iq', 'petugas', 1, 1),
('Pemilik',        'owner',   '$2b$10$y.kc9y58DoBQKkyCMGldl../YOjLZB5EF3/4wM27aTnjZdSDVh98.', 'owner',   1, NULL);

-- ============================================================
-- Seed: Kendaraan terdaftar
-- ============================================================
INSERT INTO tb_kendaraan (plat_nomor, jenis_kendaraan, warna, pemilik, id_user) VALUES
('B1111ADM', 'motor', 'Hitam',  'Administrator',  NULL),
('B2222PTG', 'motor', 'Merah',  'Petugas Parkir', NULL),
('B3333OWN', 'mobil', 'Putih',  'Pemilik',        NULL),
('B4444EXT', 'motor', 'Biru',   'Tamu 1',         NULL),
('B5555EXT', 'mobil', 'Silver', 'Tamu 2',         NULL);
