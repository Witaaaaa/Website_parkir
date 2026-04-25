/**
 * routes/admin.js
 * Semua route yang hanya bisa diakses oleh role 'admin'.
 * Mencakup: manajemen user, kendaraan, tarif, area, dan log aktivitas.
 */

const express = require('express');
const router = express.Router();
const db = require('../config/db');
const bcrypt = require('bcrypt');
const requireAuth = require('../middleware/auth');

/**
 * logAktivitas(id_user, aktivitas)
 * Jenis: async function declaration (helper/utility)
 * Menyimpan catatan aktivitas pengguna ke tabel tb_log_aktivitas.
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

// Terapkan middleware auth untuk semua route di bawah — hanya admin yang boleh akses
router.use(requireAuth('admin'));

// ============================================================
// USERS
// ============================================================

/**
 * GET /admin/users
 * Jenis: async arrow function callback
 * Ambil semua data user beserta nama area (LEFT JOIN), lalu render halaman daftar user.
 */
router.get('/users', async (req, res) => {
  try {
    const { role, status_aktif, id_area } = req.query;
    
    // Build WHERE clause dinamis
    let where = [];
    let params = [];
    
    if (role) {
      where.push('u.role = ?');
      params.push(role);
    }
    if (status_aktif !== undefined && status_aktif !== '') {
      where.push('u.status_aktif = ?');
      params.push(status_aktif);
    }
    if (id_area) {
      where.push('u.id_area = ?');
      params.push(id_area);
    }
    
    const whereClause = where.length > 0 ? 'WHERE ' + where.join(' AND ') : '';
    
    const [users] = await db.query(`
      SELECT u.*, a.nama_area
      FROM tb_user u
      LEFT JOIN tb_area_parkir a ON u.id_area = a.id_area
      ${whereClause}
      ORDER BY u.id_user DESC
    `, params);
    
    const [area] = await db.query('SELECT * FROM tb_area_parkir ORDER BY nama_area');
    
    res.render('admin/users', {
      user: req.session.user,
      data: users,
      area,
      filter_role: role || '',
      filter_status: status_aktif !== undefined ? status_aktif : '',
      filter_area: id_area || '',
      error: req.query.error || null,
      success: req.query.success || null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).render('500');
  }
});

/**
 * POST /admin/users
 * Jenis: async arrow function callback
 * Tambah user baru: validasi input → cek duplikat username → hash password → INSERT.
 * Role 'petugas' wajib memiliki id_area.
 */
router.post('/users', async (req, res) => {
  const { nama_lengkap, username, password, role, id_area } = req.body;

  if (!nama_lengkap || !username || !password || !role) {
    return res.redirect('/admin/users?error=Semua field wajib diisi');
  }
  if (username.length > 50) {
    return res.redirect('/admin/users?error=Username maksimal 50 karakter');
  }
  if (password.length > 100) {
    return res.redirect('/admin/users?error=Password maksimal 100 karakter');
  }
  if (role === 'petugas' && !id_area) {
    return res.redirect('/admin/users?error=Petugas wajib memiliki area bertugas');
  }

  try {
    const [existing] = await db.query('SELECT id_user FROM tb_user WHERE username = ?', [username]);
    if (existing.length > 0) {
      return res.redirect('/admin/users?error=Username sudah terdaftar');
    }

    // Hash password sebelum disimpan ke database
    const hashed = await bcrypt.hash(password, 10);
    await db.query(
      'INSERT INTO tb_user (nama_lengkap, username, password, role, status_aktif, id_area) VALUES (?, ?, ?, ?, 1, ?)',
      [nama_lengkap, username, hashed, role, role === 'petugas' ? id_area : null]
    );

    await logAktivitas(req.session.user.id, `Tambah user: ${username} (${role})`);
    res.redirect('/admin/users?success=1');
  } catch (err) {
    console.error(err);
    res.redirect('/admin/users?error=Gagal menambah user');
  }
});

/**
 * POST /admin/users/:id/edit
 * Jenis: async arrow function callback
 * Edit data user. Password hanya di-hash dan diupdate jika field password diisi.
 * Cek duplikat username dengan mengecualikan ID user yang sedang diedit.
 */
router.post('/users/:id/edit', async (req, res) => {
  const { id } = req.params;
  const { nama_lengkap, username, password, role, status_aktif, id_area } = req.body;

  if (!nama_lengkap || !username || !role) {
    return res.redirect('/admin/users?error=Nama, username, dan role wajib diisi');
  }
  if (username.length > 50) {
    return res.redirect('/admin/users?error=Username maksimal 50 karakter');
  }
  if (password && password.trim() !== '' && password.length > 100) {
    return res.redirect('/admin/users?error=Password maksimal 100 karakter');
  }
  if (role === 'petugas' && !id_area) {
    return res.redirect('/admin/users?error=Petugas wajib memiliki area bertugas');
  }

  try {
    const [existing] = await db.query(
      'SELECT id_user FROM tb_user WHERE username = ? AND id_user != ?',
      [username, id]
    );
    if (existing.length > 0) {
      return res.redirect('/admin/users?error=Username sudah digunakan user lain');
    }

    const aktif   = status_aktif === '1' ? 1 : 0;
    const areaVal = role === 'petugas' ? id_area : null;

    if (password && password.trim() !== '') {
      // Jika password diisi, hash ulang lalu update semua kolom
      const hashed = await bcrypt.hash(password, 10);
      await db.query(
        'UPDATE tb_user SET nama_lengkap=?, username=?, password=?, role=?, status_aktif=?, id_area=? WHERE id_user=?',
        [nama_lengkap, username, hashed, role, aktif, areaVal, id]
      );
    } else {
      // Jika password kosong, update tanpa mengubah password
      await db.query(
        'UPDATE tb_user SET nama_lengkap=?, username=?, role=?, status_aktif=?, id_area=? WHERE id_user=?',
        [nama_lengkap, username, role, aktif, areaVal, id]
      );
    }

    await logAktivitas(req.session.user.id, `Edit user ID ${id}: ${username} (${role})`);
    res.redirect('/admin/users?success=1');
  } catch (err) {
    console.error(err);
    res.redirect('/admin/users?error=Gagal mengedit user');
  }
});

/**
 * POST /admin/users/:id/delete
 * Jenis: async arrow function callback
 * Hapus user. Admin tidak bisa menghapus akunnya sendiri.
 */
router.post('/users/:id/delete', async (req, res) => {
  const { id } = req.params;
  if (parseInt(id) === req.session.user.id) {
    return res.redirect('/admin/users?error=Tidak dapat menghapus akun sendiri');
  }
  try {
    const [rows] = await db.query('SELECT username FROM tb_user WHERE id_user = ?', [id]);
    if (rows.length === 0) return res.redirect('/admin/users?error=User tidak ditemukan');

    await db.query('DELETE FROM tb_user WHERE id_user = ?', [id]);
    await logAktivitas(req.session.user.id, `Hapus user: ${rows[0].username}`);
    res.redirect('/admin/users?success=1');
  } catch (err) {
    console.error(err);
    res.redirect('/admin/users?error=Gagal menghapus user');
  }
});

// ============================================================
// KENDARAAN
// ============================================================

/**
 * GET /admin/kendaraan
 * Jenis: async arrow function callback
 * Ambil semua kendaraan terdaftar beserta username pendaftar (LEFT JOIN tb_user).
 */
router.get('/kendaraan', async (req, res) => {
  try {
    const { jenis_kendaraan } = req.query;
    
    let where = '';
    let params = [];
    
    if (jenis_kendaraan) {
      where = 'WHERE k.jenis_kendaraan = ?';
      params.push(jenis_kendaraan);
    }
    
    const [kendaraan] = await db.query(`
      SELECT k.*, u.username AS didaftarkan_oleh
      FROM tb_kendaraan k
      LEFT JOIN tb_user u ON k.id_user = u.id_user
      ${where}
      ORDER BY k.id_kendaraan DESC
    `, params);
    
    res.render('admin/kendaraan', {
      user: req.session.user,
      data: kendaraan,
      filter_jenis: jenis_kendaraan || '',
      error: req.query.error || null,
      success: req.query.success || null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).render('500');
  }
});

/**
 * POST /admin/kendaraan
 * Jenis: async arrow function callback
 * Tambah kendaraan baru. Plat nomor diubah ke uppercase dan dicek duplikat.
 */
router.post('/kendaraan', async (req, res) => {
  const { plat_nomor, jenis_kendaraan, warna, pemilik, id_user } = req.body;
  if (!plat_nomor || !jenis_kendaraan) {
    return res.redirect('/admin/kendaraan?error=Plat nomor dan jenis kendaraan wajib diisi');
  }

  // Normalisasi: hapus semua spasi dan uppercase
  const platNormalized = plat_nomor.replace(/\s+/g, '').toUpperCase();

  // Validasi panjang plat nomor (minimal 3, maksimal 15 karakter)
  if (platNormalized.length < 3) {
    return res.redirect('/admin/kendaraan?error=Plat nomor minimal 3 karakter');
  }
  if (platNormalized.length > 15) {
    return res.redirect('/admin/kendaraan?error=Plat nomor maksimal 15 karakter');
  }

  try {
    const [existing] = await db.query('SELECT id_kendaraan FROM tb_kendaraan WHERE plat_nomor = ?', [platNormalized]);
    if (existing.length > 0) return res.redirect('/admin/kendaraan?error=Plat nomor sudah terdaftar');

    await db.query(
      'INSERT INTO tb_kendaraan (plat_nomor, jenis_kendaraan, warna, pemilik, id_user) VALUES (?, ?, ?, ?, ?)',
      [platNormalized, jenis_kendaraan, warna || null, pemilik || null, req.session.user.id]
    );
    await logAktivitas(req.session.user.id, `Tambah kendaraan: ${platNormalized}`);
    res.redirect('/admin/kendaraan?success=1');
  } catch (err) {
    console.error(err);
    res.redirect('/admin/kendaraan?error=Gagal menambah kendaraan');
  }
});

/**
 * POST /admin/kendaraan/:id/edit
 * Jenis: async arrow function callback
 * Edit data kendaraan. Cek duplikat plat dengan mengecualikan ID kendaraan yang diedit.
 */
router.post('/kendaraan/:id/edit', async (req, res) => {
  const { id } = req.params;
  const { plat_nomor, jenis_kendaraan, warna, pemilik, id_user } = req.body;
  if (!plat_nomor || !jenis_kendaraan) {
    return res.redirect('/admin/kendaraan?error=Plat nomor dan jenis kendaraan wajib diisi');
  }

  // Normalisasi: hapus semua spasi dan uppercase
  const platNormalized = plat_nomor.replace(/\s+/g, '').toUpperCase();

  // Validasi panjang plat nomor (minimal 3, maksimal 15 karakter)
  if (platNormalized.length < 3) {
    return res.redirect('/admin/kendaraan?error=Plat nomor minimal 3 karakter');
  }
  if (platNormalized.length > 15) {
    return res.redirect('/admin/kendaraan?error=Plat nomor maksimal 15 karakter');
  }

  try {
    const [existing] = await db.query(
      'SELECT id_kendaraan FROM tb_kendaraan WHERE plat_nomor = ? AND id_kendaraan != ?',
      [platNormalized, id]
    );
    if (existing.length > 0) return res.redirect('/admin/kendaraan?error=Plat nomor sudah digunakan');

    await db.query(
      'UPDATE tb_kendaraan SET plat_nomor=?, jenis_kendaraan=?, warna=?, pemilik=?, id_user=? WHERE id_kendaraan=?',
      [platNormalized, jenis_kendaraan, warna || null, pemilik || null, id_user || null, id]
    );
    await logAktivitas(req.session.user.id, `Edit kendaraan ID ${id}: ${platNormalized}`);
    res.redirect('/admin/kendaraan?success=1');
  } catch (err) {
    console.error(err);
    res.redirect('/admin/kendaraan?error=Gagal mengedit kendaraan');
  }
});

/**
 * POST /admin/kendaraan/:id/delete
 * Jenis: async arrow function callback
 * Hapus kendaraan berdasarkan ID.
 */
router.post('/kendaraan/:id/delete', async (req, res) => {
  const { id } = req.params;
  try {
    const [rows] = await db.query('SELECT plat_nomor FROM tb_kendaraan WHERE id_kendaraan = ?', [id]);
    if (rows.length === 0) return res.redirect('/admin/kendaraan?error=Kendaraan tidak ditemukan');

    await db.query('DELETE FROM tb_kendaraan WHERE id_kendaraan = ?', [id]);
    await logAktivitas(req.session.user.id, `Hapus kendaraan: ${rows[0].plat_nomor}`);
    res.redirect('/admin/kendaraan?success=1');
  } catch (err) {
    console.error(err);
    res.redirect('/admin/kendaraan?error=Gagal menghapus kendaraan');
  }
});

// ============================================================
// TARIF
// ============================================================

/**
 * GET /admin/tarif
 * Jenis: async arrow function callback
 * Ambil semua data tarif, render halaman daftar tarif.
 */
router.get('/tarif', async (req, res) => {
  try {
    const [tarif] = await db.query('SELECT * FROM tb_tarif ORDER BY id_tarif DESC');
    res.render('admin/tarif', {
      user: req.session.user,
      data: tarif,
      error: req.query.error || null,
      success: req.query.success || null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).render('500');
  }
});

/**
 * POST /admin/tarif
 * Jenis: async arrow function callback
 * Tambah tarif baru. Validasi nominal tidak boleh negatif dan cek duplikat jenis kendaraan.
 */
router.post('/tarif', async (req, res) => {
  const { jenis_kendaraan, tarif_per_jam } = req.body;
  if (!jenis_kendaraan || tarif_per_jam === undefined || tarif_per_jam === '') {
    return res.redirect('/admin/tarif?error=Semua+field+wajib+diisi');
  }
  const nominal = parseFloat(tarif_per_jam);
  if (isNaN(nominal) || nominal < 0) {
    return res.redirect('/admin/tarif?error=Tarif+tidak+boleh+negatif');
  }
  try {
    // Cek apakah jenis kendaraan sudah ada
    const [existing] = await db.query(
      'SELECT id_tarif FROM tb_tarif WHERE jenis_kendaraan = ?',
      [jenis_kendaraan]
    );
    if (existing.length > 0) {
      return res.redirect(`/admin/tarif?error=Tarif+untuk+${encodeURIComponent(jenis_kendaraan)}+sudah+ada`);
    }

    await db.query('INSERT INTO tb_tarif (jenis_kendaraan, tarif_per_jam) VALUES (?, ?)', [jenis_kendaraan, nominal]);
    await logAktivitas(req.session.user.id, `Tambah tarif: ${jenis_kendaraan} = Rp ${nominal}`);
    res.redirect('/admin/tarif?success=1');
  } catch (err) {
    console.error(err);
    res.redirect('/admin/tarif?error=Gagal+menambah+tarif');
  }
});

/**
 * POST /admin/tarif/:id/edit
 * Jenis: async arrow function callback
 * Edit tarif berdasarkan ID. Validasi nominal tidak boleh negatif dan cek duplikat jenis kendaraan.
 */
router.post('/tarif/:id/edit', async (req, res) => {
  const { id } = req.params;
  const { jenis_kendaraan, tarif_per_jam } = req.body;
  if (!jenis_kendaraan || tarif_per_jam === undefined || tarif_per_jam === '') {
    return res.redirect('/admin/tarif?error=Semua+field+wajib+diisi');
  }
  const nominal = parseFloat(tarif_per_jam);
  if (isNaN(nominal) || nominal < 0) {
    return res.redirect('/admin/tarif?error=Tarif+tidak+boleh+negatif');
  }
  try {
    // Cek apakah jenis kendaraan sudah digunakan oleh tarif lain
    const [existing] = await db.query(
      'SELECT id_tarif FROM tb_tarif WHERE jenis_kendaraan = ? AND id_tarif != ?',
      [jenis_kendaraan, id]
    );
    if (existing.length > 0) {
      return res.redirect(`/admin/tarif?error=Tarif+untuk+${encodeURIComponent(jenis_kendaraan)}+sudah+ada`);
    }

    await db.query('UPDATE tb_tarif SET jenis_kendaraan=?, tarif_per_jam=? WHERE id_tarif=?', [jenis_kendaraan, nominal, id]);
    await logAktivitas(req.session.user.id, `Edit tarif ID ${id}: ${jenis_kendaraan} = Rp ${nominal}`);
    res.redirect('/admin/tarif?success=1');
  } catch (err) {
    console.error(err);
    res.redirect('/admin/tarif?error=Gagal+mengedit+tarif');
  }
});

/**
 * POST /admin/tarif/:id/delete
 * Jenis: async arrow function callback
 * Hapus tarif berdasarkan ID. Cek apakah tarif sedang digunakan di transaksi aktif.
 */
router.post('/tarif/:id/delete', async (req, res) => {
  const { id } = req.params;
  try {
    const [rows] = await db.query('SELECT jenis_kendaraan FROM tb_tarif WHERE id_tarif = ?', [id]);
    if (rows.length === 0) return res.redirect('/admin/tarif?error=Tarif+tidak+ditemukan');

    // Cek apakah tarif sedang digunakan di transaksi aktif
    const [transaksiAktif] = await db.query(
      "SELECT COUNT(*) as jumlah FROM tb_transaksi WHERE id_tarif = ? AND status = 'masuk'",
      [id]
    );
    if (transaksiAktif[0].jumlah > 0) {
      return res.redirect(`/admin/tarif?error=Tarif+${encodeURIComponent(rows[0].jenis_kendaraan)}+sedang+digunakan+di+${transaksiAktif[0].jumlah}+transaksi+aktif`);
    }

    await db.query('DELETE FROM tb_tarif WHERE id_tarif = ?', [id]);
    await logAktivitas(req.session.user.id, `Hapus tarif: ${rows[0].jenis_kendaraan}`);
    res.redirect('/admin/tarif?success=1');
  } catch (err) {
    console.error(err);
    res.redirect('/admin/tarif?error=Gagal+menghapus+tarif');
  }
});

// ============================================================
// AREA
// ============================================================

/**
 * GET /admin/area
 * Jenis: async arrow function callback
 * Ambil semua data area parkir, render halaman daftar area.
 */
router.get('/area', async (req, res) => {
  try {
    const [area] = await db.query('SELECT * FROM tb_area_parkir ORDER BY id_area DESC');
    res.render('admin/area', {
      user: req.session.user,
      data: area,
      error: req.query.error || null,
      success: req.query.success || null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).render('500');
  }
});

/**
 * POST /admin/area
 * Jenis: async arrow function callback
 * Tambah area parkir baru. Validasi kapasitas minimal 1.
 */
router.post('/area', async (req, res) => {
  const { nama_area, kapasitas } = req.body;
  if (!nama_area || kapasitas === undefined || kapasitas === '') {
    return res.redirect('/admin/area?error=Semua field wajib diisi');
  }
  const kap = parseInt(kapasitas, 10);
  if (isNaN(kap) || kap < 1) return res.redirect('/admin/area?error=Kapasitas minimal 1');
  try {
    await db.query('INSERT INTO tb_area_parkir (nama_area, kapasitas, terisi) VALUES (?, ?, 0)', [nama_area, kap]);
    await logAktivitas(req.session.user.id, `Tambah area: ${nama_area} (kapasitas: ${kap})`);
    res.redirect('/admin/area?success=1');
  } catch (err) {
    console.error(err);
    res.redirect('/admin/area?error=Gagal menambah area');
  }
});

/**
 * POST /admin/area/:id/edit
 * Jenis: async arrow function callback
 * Edit area parkir. Validasi kapasitas minimal 1.
 */
router.post('/area/:id/edit', async (req, res) => {
  const { id } = req.params;
  const { nama_area, kapasitas } = req.body;
  if (!nama_area || kapasitas === undefined || kapasitas === '') {
    return res.redirect('/admin/area?error=Semua field wajib diisi');
  }
  const kap = parseInt(kapasitas, 10);
  if (isNaN(kap) || kap < 1) return res.redirect('/admin/area?error=Kapasitas minimal 1');
  try {
    await db.query('UPDATE tb_area_parkir SET nama_area=?, kapasitas=? WHERE id_area=?', [nama_area, kap, id]);
    await logAktivitas(req.session.user.id, `Edit area ID ${id}: ${nama_area}`);
    res.redirect('/admin/area?success=1');
  } catch (err) {
    console.error(err);
    res.redirect('/admin/area?error=Gagal mengedit area');
  }
});

/**
 * POST /admin/area/:id/delete
 * Jenis: async arrow function callback
 * Hapus area parkir berdasarkan ID.
 */
router.post('/area/:id/delete', async (req, res) => {
  const { id } = req.params;
  try {
    const [rows] = await db.query('SELECT nama_area FROM tb_area_parkir WHERE id_area = ?', [id]);
    if (rows.length === 0) return res.redirect('/admin/area?error=Area tidak ditemukan');
    await db.query('DELETE FROM tb_area_parkir WHERE id_area = ?', [id]);
    await logAktivitas(req.session.user.id, `Hapus area: ${rows[0].nama_area}`);
    res.redirect('/admin/area?success=1');
  } catch (err) {
    console.error(err);
    res.redirect('/admin/area?error=Gagal menghapus area');
  }
});

// ============================================================
// LOG AKTIVITAS
// ============================================================

/**
 * GET /admin/log
 * Jenis: async arrow function callback
 * Ambil semua log aktivitas diurutkan dari yang terbaru (DESC),
 * JOIN ke tb_user untuk mendapatkan username pelaku aksi.
 */
router.get('/log', async (req, res) => {
  try {
    const { id_user, start_date, end_date } = req.query;
    
    let where = [];
    let params = [];
    
    if (id_user) {
      where.push('l.id_user = ?');
      params.push(id_user);
    }
    if (start_date && end_date) {
      where.push('DATE(l.waktu_aktivitas) BETWEEN ? AND ?');
      params.push(start_date, end_date);
    }
    
    const whereClause = where.length > 0 ? 'WHERE ' + where.join(' AND ') : '';
    
    const [logs] = await db.query(`
      SELECT l.id_log, u.username, l.aktivitas, l.waktu_aktivitas
      FROM tb_log_aktivitas l
      LEFT JOIN tb_user u ON l.id_user = u.id_user
      ${whereClause}
      ORDER BY l.waktu_aktivitas DESC
    `, params);
    
    const [users] = await db.query('SELECT id_user, username FROM tb_user ORDER BY username');
    
    res.render('admin/log', {
      user: req.session.user,
      data: logs,
      users,
      filter_user: id_user || '',
      filter_start: start_date || '',
      filter_end: end_date || '',
      error: req.query.error || null,
      success: req.query.success || null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).render('500');
  }
});

module.exports = router;
