/**
 * routes/owner.js
 * Route yang hanya bisa diakses oleh role 'owner'.
 * Menampilkan laporan pendapatan parkir dengan berbagai filter.
 */

const express = require('express');
const router = express.Router();
const db = require('../config/db');
const requireAuth = require('../middleware/auth');

// Terapkan middleware auth — hanya owner yang boleh akses
router.use(requireAuth('owner'));

/**
 * GET /owner/laporan
 * Jenis: async arrow function callback
 * Menampilkan laporan pendapatan dengan filter dinamis:
 * - Filter tanggal: start_date & end_date (manual) atau preset (hari_ini, minggu_ini, bulan_ini)
 * - Filter area: id_area
 * - Filter jenis kendaraan: jenis_kendaraan
 *
 * Proses:
 * 1. Tentukan rentang tanggal dari preset atau input manual
 * 2. Build query WHERE secara dinamis sesuai filter yang aktif
 * 3. Hitung total_pendapatan menggunakan Array.reduce()
 * 4. Hitung rata_per_hari berdasarkan selisih tanggal
 * 5. Render halaman laporan dengan semua data hasil query
 */
router.get('/laporan', async (req, res) => {
  const user = req.session.user;
  const { start_date, end_date, id_area, jenis_kendaraan, metode_pembayaran, preset } = req.query;

  // Tentukan rentang tanggal berdasarkan preset yang dipilih
  let sd = start_date, ed = end_date;
  if (preset === 'hari_ini') {
    const today = new Date().toISOString().slice(0, 10);
    sd = ed = today;
  } else if (preset === 'minggu_ini') {
    // Hitung Senin dan Minggu pada minggu berjalan
    const now = new Date();
    const day = now.getDay() || 7;
    const mon = new Date(now); mon.setDate(now.getDate() - day + 1);
    const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
    sd = mon.toISOString().slice(0, 10);
    ed = sun.toISOString().slice(0, 10);
  } else if (preset === 'bulan_ini') {
    // Hitung tanggal 1 dan akhir bulan berjalan
    const now = new Date();
    sd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    ed = last.toISOString().slice(0, 10);
  }

  try {
    // Build klausa WHERE secara dinamis berdasarkan filter yang aktif
    let where = ["t.status = 'keluar'"];
    let params = [];

    if (sd && ed) {
      where.push('DATE(t.waktu_keluar) BETWEEN ? AND ?');
      params.push(sd, ed);
    } else {
      // Default: tampilkan data hari ini jika tidak ada filter tanggal
      where.push('DATE(t.waktu_keluar) = CURDATE()');
    }
    if (id_area)            { where.push('t.id_area = ?');            params.push(id_area); }
    if (jenis_kendaraan)    { where.push('k.jenis_kendaraan = ?');   params.push(jenis_kendaraan); }
    if (metode_pembayaran)  { where.push('t.metode_pembayaran = ?'); params.push(metode_pembayaran); }

    const [rows] = await db.query(
      `SELECT t.*, k.plat_nomor, k.jenis_kendaraan, a.nama_area
       FROM tb_transaksi t
       JOIN tb_kendaraan k ON t.id_kendaraan = k.id_kendaraan
       JOIN tb_area_parkir a ON t.id_area = a.id_area
       WHERE ${where.join(' AND ')}
       ORDER BY t.waktu_keluar DESC`,
      params
    );

    const [areaList] = await db.query('SELECT * FROM tb_area_parkir ORDER BY nama_area');

    // Hitung total pendapatan dengan menjumlahkan semua biaya_total menggunakan reduce
    const total_pendapatan = rows.reduce((s, r) => s + parseFloat(r.biaya_total || 0), 0);
    const total_transaksi  = rows.length;

    // Hitung rata-rata pendapatan per hari - PERBAIKAN
    // Hitung berdasarkan jumlah hari yang benar-benar ada transaksi
    let rata_per_hari = 0;
    if (rows.length > 0) {
      if (sd && ed) {
        // Hitung jumlah hari unik yang ada transaksi
        const uniqueDates = new Set(rows.map(r => {
          const date = new Date(r.waktu_keluar);
          return date.toISOString().slice(0, 10);
        }));
        const jumlahHariAktif = uniqueDates.size;
        rata_per_hari = jumlahHariAktif > 0 ? total_pendapatan / jumlahHariAktif : total_pendapatan;
      } else {
        // Jika tidak ada filter tanggal (hari ini), rata-rata = total
        rata_per_hari = total_pendapatan;
      }
    }

    res.render('owner/laporan', {
      user, data: rows, areaList,
      total_pendapatan, total_transaksi, rata_per_hari,
      start_date: sd || '', end_date: ed || '',
      filter_area: id_area || '', 
      filter_jenis: jenis_kendaraan || '',
      filter_metode: metode_pembayaran || '',
      preset: preset || '',
    });
  } catch (err) {
    console.error(err);
    // Jika query gagal, render halaman dengan data kosong dan pesan error
    res.render('owner/laporan', {
      user, data: [], areaList: [],
      total_pendapatan: 0, total_transaksi: 0, rata_per_hari: 0,
      start_date: '', end_date: '',
      filter_area: '', filter_jenis: '', filter_metode: '', preset: '',
      error: 'Gagal mengambil data laporan.',
    });
  }
});

module.exports = router;
