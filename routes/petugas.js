/**
 * routes/petugas.js
 * Semua route yang hanya bisa diakses oleh role 'petugas'.
 * Mencakup: transaksi masuk, transaksi keluar, pembayaran Midtrans, dan cetak struk.
 */

const express = require('express');
const router = express.Router();
const db = require('../config/db');
const requireAuth = require('../middleware/auth');
const midtransClient = require('midtrans-client');
const crypto = require('crypto');

/**
 * hitungBiaya(durasi_menit, tarif_per_jam)
 * Jenis: pure function (regular function declaration)
 * Menghitung total biaya parkir berdasarkan durasi dan tarif per jam.
 * Tidak ada side effect — tidak akses DB, tidak ubah state apapun.
 * Diekspor agar bisa diuji secara terpisah (unit testing).
 *
 * @param {number} durasi_menit  - Durasi parkir dalam menit
 * @param {number} tarif_per_jam - Tarif parkir per jam dalam rupiah
 * @returns {number} Total biaya parkir (minimal 1 jam)
 *
 * Rumus: CEIL(durasi_menit / 60) * tarif_per_jam, minimal 1 jam
 */
function hitungBiaya(durasi_menit, tarif_per_jam) {
  const jam = Math.ceil(durasi_menit / 60);
  return (jam < 1 ? 1 : jam) * tarif_per_jam;
}

const snap = new midtransClient.Snap({
  isProduction: false,
  serverKey: process.env.MIDTRANS_SERVER_KEY,
  clientKey: process.env.MIDTRANS_CLIENT_KEY
});

/**
 * logAktivitas(id_user, aktivitas)
 * Jenis: async function declaration (helper/utility)
 * Menyimpan catatan aktivitas petugas ke tabel tb_log_aktivitas.
 *
 * @param {number} id_user   - ID user yang melakukan aksi
 * @param {string} aktivitas - Deskripsi aksi yang dilakukan
 */
async function logAktivitas(id_user, aktivitas) {
  await db.query(
    'INSERT INTO tb_log_aktivitas (id_user, aktivitas) VALUES (?, ?)',
    [id_user, aktivitas]
  );
}

// Terapkan middleware auth untuk semua route di bawah — hanya petugas yang boleh akses
router.use(requireAuth('petugas'));

// ─── CEK KENDARAAN ───────────────────────────────────────────────────────────

/**
 * GET /petugas/cek-kendaraan?plat=...
 * Jenis: async arrow function callback
 * Cek apakah plat nomor sudah terdaftar di tb_kendaraan.
 * Digunakan oleh form transaksi masuk untuk autofill jenis kendaraan.
 * Mengembalikan JSON: { terdaftar, jenis_kendaraan, pemilik }
 */
router.get('/cek-kendaraan', async (req, res) => {
  const { plat } = req.query;
  if (!plat) return res.json({ terdaftar: false });
  
  // Normalisasi: hapus semua spasi dan uppercase
  const platNormalized = plat.replace(/\s+/g, '').toUpperCase();
  
  try {
    const [rows] = await db.query(
      'SELECT jenis_kendaraan, pemilik, warna FROM tb_kendaraan WHERE plat_nomor = ?',
      [platNormalized]
    );
    res.json({
      terdaftar: rows.length > 0,
      jenis_kendaraan: rows[0]?.jenis_kendaraan || null,
      pemilik: rows[0]?.pemilik || null,
      warna: rows[0]?.warna || null
    });
  } catch (err) {
    res.json({ terdaftar: false });
  }
});

// ─── TRANSAKSI MASUK ─────────────────────────────────────────────────────────

/**
 * GET /petugas/masuk
 * Jenis: async arrow function callback
 * Render form transaksi masuk beserta data tarif dan area dari DB
 * untuk mengisi dropdown pilihan.
 */
router.get('/masuk', async (req, res) => {
  try {
    const [tarif] = await db.query('SELECT * FROM tb_tarif ORDER BY jenis_kendaraan');
    
    // Ambil info kapasitas area petugas
    let areaInfo = null;
    if (req.session.user.id_area) {
      const [[area]] = await db.query(
        'SELECT nama_area, kapasitas, terisi FROM tb_area_parkir WHERE id_area = ?',
        [req.session.user.id_area]
      );
      areaInfo = area || null;
    }
    
    res.render('petugas/transaksi-masuk', {
      user: req.session.user,
      tarif,
      areaInfo,
      error: req.query.error || null,
      success: req.query.success || null
    });
  } catch (err) {
    console.error(err);
    res.status(500).render('500');
  }
});

/**
 * POST /petugas/masuk
 * Jenis: async arrow function callback
 * Proses pencatatan kendaraan masuk:
 * 1. Validasi field wajib
 * 2. Cek/insert kendaraan ke tb_kendaraan (auto-register jika belum ada)
 * 3. Cek apakah kendaraan masih aktif di dalam area (cegah duplikat)
 * 4. INSERT transaksi baru dengan waktu_masuk = NOW()
 * 5. Update kolom 'terisi' di tb_area_parkir (+1)
 * 6. Catat log aktivitas
 */
router.post('/masuk', async (req, res) => {
  const { plat_nomor, jenis_kendaraan, jenis_kendaraan_hidden, id_tarif, warna, pemilik } = req.body;
  const jenisKendaraan = jenis_kendaraan_hidden || jenis_kendaraan;
  
  // Area otomatis dari session petugas
  const id_area = req.session.user.id_area;

  if (!plat_nomor || !jenisKendaraan || !id_tarif) {
    return res.redirect('/petugas/masuk?error=Semua+field+wajib+diisi');
  }

  // Validasi petugas harus punya area
  if (!id_area) {
    return res.redirect('/petugas/masuk?error=Anda+belum+ditugaskan+ke+area+parkir.+Hubungi+admin');
  }

  // Normalisasi: hapus semua spasi dan uppercase
  const platNormalized = plat_nomor.replace(/\s+/g, '').toUpperCase();

  // Validasi panjang plat nomor (minimal 3, maksimal 15 karakter)
  if (platNormalized.length < 3) {
    return res.redirect('/petugas/masuk?error=Plat+nomor+minimal+3+karakter');
  }
  if (platNormalized.length > 15) {
    return res.redirect('/petugas/masuk?error=Plat+nomor+maksimal+15+karakter');
  }

  try {
    // Cek apakah area parkir masih memiliki slot kosong
    const [[area]] = await db.query(
      'SELECT nama_area, kapasitas, terisi FROM tb_area_parkir WHERE id_area = ?',
      [id_area]
    );
    
    if (!area) {
      return res.redirect('/petugas/masuk?error=Area+parkir+tidak+ditemukan');
    }
    
    if (area.terisi >= area.kapasitas) {
      return res.redirect(`/petugas/masuk?error=Area+${encodeURIComponent(area.nama_area)}+sudah+penuh+(${area.terisi}/${area.kapasitas})`);
    }

    // Cek apakah kendaraan sudah terdaftar, jika belum auto-register
    let [kendaraanRows] = await db.query(
      'SELECT id_kendaraan FROM tb_kendaraan WHERE plat_nomor = ?', [platNormalized]
    );
    let id_kendaraan;
    let isNewKendaraan = false;
    if (kendaraanRows.length > 0) {
      id_kendaraan = kendaraanRows[0].id_kendaraan;
      // Kendaraan lama: data tidak diubah dari form transaksi
    } else {
      // Kendaraan baru: insert otomatis ke tb_kendaraan
      const [result] = await db.query(
        'INSERT INTO tb_kendaraan (plat_nomor, jenis_kendaraan, warna, pemilik, id_user) VALUES (?, ?, ?, ?, ?)',
        [platNormalized, jenisKendaraan, warna || null, pemilik || null, req.session.user.id]
      );
      id_kendaraan = result.insertId;
      isNewKendaraan = true;
    }

    // Cegah kendaraan masuk dua kali jika masih berstatus 'masuk'
    const [aktif] = await db.query(
      "SELECT id_parkir FROM tb_transaksi WHERE id_kendaraan = ? AND status = 'masuk'",
      [id_kendaraan]
    );
    if (aktif.length > 0) {
      return res.redirect('/petugas/masuk?error=Kendaraan+masih+dalam+area+parkir');
    }

    // Simpan transaksi baru
    await db.query(
      `INSERT INTO tb_transaksi (id_kendaraan, waktu_masuk, id_tarif, biaya_total, status, id_user, id_area, metode_pembayaran)
       VALUES (?, NOW(), ?, 0, 'masuk', ?, ?, 'tunai')`,
      [id_kendaraan, id_tarif, req.session.user.id, id_area]
    );

    // Tambah jumlah slot terisi di area
    await db.query('UPDATE tb_area_parkir SET terisi = terisi + 1 WHERE id_area = ?', [id_area]);

    const logMsg = isNewKendaraan
      ? `Kendaraan masuk & daftar baru: ${platNormalized} (${jenisKendaraan}) - ${area.nama_area}`
      : `Kendaraan masuk: ${platNormalized} (${jenisKendaraan}) - ${area.nama_area}`;
    await logAktivitas(req.session.user.id, logMsg);

    res.redirect('/petugas/masuk?success=Kendaraan+berhasil+dicatat');
  } catch (err) {
    console.error(err);
    res.redirect('/petugas/masuk?error=Terjadi+kesalahan+server');
  }
});

// ─── PREVIEW BIAYA ───────────────────────────────────────────────────────────

/**
 * GET /petugas/keluar/:id/preview
 * Jenis: async arrow function callback
 * Hitung estimasi biaya real-time tanpa menyimpan ke database.
 * Digunakan oleh dialog konfirmasi bayar tunai untuk menampilkan total biaya.
 * Mengembalikan JSON: { total_biaya }
 */
router.get('/keluar/:id/preview', async (req, res) => {
  const { id } = req.params;
  try {
    const [[transaksi]] = await db.query(
      `SELECT t.waktu_masuk, tf.tarif_per_jam
       FROM tb_transaksi t
       JOIN tb_tarif tf ON t.id_tarif = tf.id_tarif
       WHERE t.id_parkir = ? AND t.status = 'masuk'`,
      [id]
    );
    if (!transaksi) return res.json({ total_biaya: 0 });
    const durasi_menit = Math.ceil((new Date() - new Date(transaksi.waktu_masuk)) / 60000) || 1;
    const total_biaya  = hitungBiaya(durasi_menit, transaksi.tarif_per_jam);
    res.json({ total_biaya });
  } catch (err) {
    res.json({ total_biaya: 0 });
  }
});

// ─── TRANSAKSI KELUAR ────────────────────────────────────────────────────────

/**
 * GET /petugas/keluar?plat=...
 * Jenis: async arrow function callback
 * Cari transaksi aktif berdasarkan plat nomor (query param).
 * Jika ditemukan, render halaman keluar dengan detail transaksi.
 * Jika tidak ditemukan, render halaman dengan pesan "tidak ditemukan".
 */
router.get('/keluar', async (req, res) => {
  const { plat, jenis_kendaraan } = req.query;
  let transaksi = null;
  let kendaraanMasuk = [];

  try {
    // Jika ada pencarian plat
    if (plat) {
      // Normalisasi: hapus semua spasi dan uppercase
      const platNormalized = plat.replace(/\s+/g, '').toUpperCase();
      
      const [rows] = await db.query(
        `SELECT t.*, k.plat_nomor, k.jenis_kendaraan, a.nama_area, tf.tarif_per_jam
         FROM tb_transaksi t
         JOIN tb_kendaraan k ON t.id_kendaraan = k.id_kendaraan
         JOIN tb_area_parkir a ON t.id_area = a.id_area
         JOIN tb_tarif tf ON t.id_tarif = tf.id_tarif
         WHERE k.plat_nomor = ? AND t.status = 'masuk'
         ORDER BY t.waktu_masuk DESC
         LIMIT 1`,
        [platNormalized]
      );
      transaksi = rows[0] || null;
    }

    // Ambil semua kendaraan yang masih masuk (status='masuk') untuk history
    let whereClause = "t.status = 'masuk'";
    let params = [];
    
    if (jenis_kendaraan) {
      whereClause += " AND k.jenis_kendaraan = ?";
      params.push(jenis_kendaraan);
    }

    const [masukRows] = await db.query(
      `SELECT t.id_parkir, k.plat_nomor, k.jenis_kendaraan, a.nama_area, t.waktu_masuk, tf.tarif_per_jam
       FROM tb_transaksi t
       JOIN tb_kendaraan k ON t.id_kendaraan = k.id_kendaraan
       JOIN tb_area_parkir a ON t.id_area = a.id_area
       JOIN tb_tarif tf ON t.id_tarif = tf.id_tarif
       WHERE ${whereClause}
       ORDER BY t.waktu_masuk DESC`,
      params
    );
    kendaraanMasuk = masukRows;

    res.render('petugas/transaksi-keluar', {
      user: req.session.user,
      transaksi,
      kendaraanMasuk,
      platQuery: req.query.plat || null,
      filterJenis: jenis_kendaraan || '',
      error: req.query.error || null,
      success: req.query.success || null
    });
  } catch (err) {
    console.error(err);
    res.status(500).render('500');
  }
});

/**
 * POST /petugas/keluar/:id
 * Jenis: async arrow function callback
 * Proses kendaraan keluar dan pembayaran:
 *
 * Alur TUNAI:
 * 1. Hitung biaya via hitungBiaya()
 * 2. UPDATE transaksi: waktu_keluar, durasi_jam, biaya_total, uang_diterima, status='keluar'
 * 3. Kurangi slot terisi di area (GREATEST agar tidak negatif)
 * 4. Catat log, return JSON { redirect: '/petugas/struk/:id' }
 *
 * Alur NON-TUNAI (Midtrans):
 * 1. Hitung biaya via hitungBiaya()
 * 2. UPDATE transaksi dengan order_id unik dan status='keluar'
 * 3. Kurangi slot terisi di area
 * 4. Buat Midtrans Snap token via snap.createTransactionToken()
 * 5. Return JSON { token, total_biaya, id } → client buka Snap popup
 */
router.post('/keluar/:id', async (req, res) => {
  const { id } = req.params;
  const { metode_bayar, uang_diterima } = req.body;

  try {
    const [[transaksi]] = await db.query(
      `SELECT t.*, tf.tarif_per_jam, k.plat_nomor
       FROM tb_transaksi t
       JOIN tb_tarif tf ON t.id_tarif = tf.id_tarif
       JOIN tb_kendaraan k ON t.id_kendaraan = k.id_kendaraan
       WHERE t.id_parkir = ? AND t.status = 'masuk'`,
      [id]
    );

    if (!transaksi) {
      return res.status(404).json({ error: 'Transaksi tidak ditemukan atau sudah selesai' });
    }

    const waktu_keluar = new Date();
    const waktu_masuk  = new Date(transaksi.waktu_masuk);
    const durasi_menit = Math.ceil((waktu_keluar - waktu_masuk) / 60000) || 1;
    const durasi_jam   = Math.ceil(durasi_menit / 60) < 1 ? 1 : Math.ceil(durasi_menit / 60);
    const total_biaya  = hitungBiaya(durasi_menit, transaksi.tarif_per_jam);

    if (metode_bayar === 'tunai') {
      // Pembayaran tunai: langsung selesaikan transaksi
      const diterima = parseInt(uang_diterima) || total_biaya;
      await db.query(
        `UPDATE tb_transaksi SET waktu_keluar=?, durasi_jam=?, biaya_total=?, uang_diterima=?, metode_pembayaran='tunai', status='keluar' WHERE id_parkir=?`,
        [waktu_keluar, durasi_jam, total_biaya, diterima, id]
      );
      await db.query('UPDATE tb_area_parkir SET terisi = GREATEST(terisi - 1, 0) WHERE id_area = ?', [transaksi.id_area]);
      await logAktivitas(req.session.user.id, `Kendaraan keluar: ${transaksi.plat_nomor} (tunai) - durasi: ${durasi_jam} jam - biaya: Rp ${total_biaya}`);
      return res.json({ redirect: `/petugas/struk/${id}` });
    }

    // Pembayaran non-tunai: buat order_id unik dan Midtrans Snap token
    const order_id = `PARKIR-${id}-${Date.now()}`;

    await db.query(
      `UPDATE tb_transaksi
       SET waktu_keluar=?, durasi_jam=?, biaya_total=?, order_id=?, metode_pembayaran='non-tunai', status='keluar'
       WHERE id_parkir=?`,
      [waktu_keluar, durasi_jam, total_biaya, order_id, id]
    );

    await db.query(
      'UPDATE tb_area_parkir SET terisi = GREATEST(terisi - 1, 0) WHERE id_area = ?',
      [transaksi.id_area]
    );

    await logAktivitas(
      req.session.user.id,
      `Kendaraan keluar: ${transaksi.plat_nomor} (non-tunai) - durasi: ${durasi_jam} jam - biaya: Rp ${total_biaya}`
    );

    // Buat Midtrans Snap token untuk ditampilkan di popup browser
    const parameter = {
      transaction_details: { order_id, gross_amount: total_biaya },
      customer_details: { first_name: transaksi.plat_nomor }
    };

    const token = await snap.createTransactionToken(parameter);

    return res.json({ token, total_biaya, id });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});

// ─── MIDTRANS CALLBACK ───────────────────────────────────────────────────────

/**
 * POST /petugas/payment/callback
 * Jenis: async arrow function callback
 * Menerima notifikasi pembayaran dari server Midtrans (webhook).
 *
 * Proses:
 * 1. Verifikasi signature_key dengan SHA512: order_id + status_code + gross_amount + serverKey
 * 2. Jika signature tidak valid → tolak dengan 400
 * 3. Jika pembayaran sukses (settlement/capture+accept) → UPDATE status transaksi
 * 4. Kurangi slot terisi di area parkir
 */
router.post('/payment/callback', async (req, res) => {
  try {
    const { order_id, status_code, gross_amount, signature_key, transaction_status, fraud_status } = req.body;

    // Verifikasi signature dari Midtrans untuk memastikan request asli
    const serverKey = 'Mid-server-N8IgpMX0XTtbC6bPVGw7hzgH';
    const expected  = crypto.createHash('sha512')
      .update(`${order_id}${status_code}${gross_amount}${serverKey}`)
      .digest('hex');

    if (signature_key !== expected) return res.status(400).json({ error: 'Invalid signature' });

    // Ekstrak ID transaksi dari format order_id: "PARKIR-{id}-{timestamp}"
    const transaksiId = order_id.split('-')[1];
    if (!transaksiId) return res.status(400).json({ error: 'Invalid order_id' });

    const isSuccess = transaction_status === 'settlement' ||
      (transaction_status === 'capture' && fraud_status === 'accept');

    if (isSuccess) {
      const [[trx]] = await db.query(
        "SELECT id_area, biaya_total FROM tb_transaksi WHERE id_parkir = ?",
        [transaksiId]
      );

      if (trx) {
        await db.query(
          "UPDATE tb_transaksi SET status='keluar', waktu_keluar=NOW(), biaya_total=? WHERE id_parkir=?",
          [gross_amount, transaksiId]
        );
      }
    }

    return res.status(200).json({ status: 'ok' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Server error' });
  }
});

// ─── STRUK ───────────────────────────────────────────────────────────────────

/**
 * GET /petugas/struk/:id
 * Jenis: async arrow function callback
 * Ambil data transaksi lengkap (JOIN kendaraan + area) lalu render halaman struk.
 * Halaman struk dioptimalkan untuk printer thermal 80mm dengan CSS print media query.
 */
router.get('/struk/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const [[transaksi]] = await db.query(
      `SELECT t.*, k.plat_nomor, k.jenis_kendaraan, a.nama_area
       FROM tb_transaksi t
       JOIN tb_kendaraan k ON t.id_kendaraan = k.id_kendaraan
       JOIN tb_area_parkir a ON t.id_area = a.id_area
       WHERE t.id_parkir = ?`,
      [id]
    );

    if (!transaksi) return res.status(404).render('404');

    res.render('petugas/struk', { user: req.session.user, transaksi });
  } catch (err) {
    console.error(err);
    res.status(500).render('500');
  }
});

// Export router dan hitungBiaya (hitungBiaya diekspor untuk unit testing)
module.exports = { router, hitungBiaya };
