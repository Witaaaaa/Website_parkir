/**
 * routes/auth.js
 * Menangani autentikasi: login, logout, dan redirect awal.
 */

const express = require('express');
const router = express.Router();
const db = require('../config/db');
const bcrypt = require('bcrypt');

/**
 * GET /
 * Jenis: arrow function callback
 * Redirect ke halaman login.
 */
router.get('/', (req, res) => {
  res.redirect('/login');
});

/**
 * GET /login
 * Jenis: arrow function callback
 * Render halaman login.
 * Jika user sudah punya session aktif, langsung redirect ke dashboard sesuai role.
 */
router.get('/login', (req, res) => {
  if (req.session.user) {
    const role = req.session.user.role;
    if (role === 'admin')   return res.redirect('/admin/users');
    if (role === 'petugas') return res.redirect('/petugas/masuk');
    if (role === 'owner')   return res.redirect('/owner/laporan');
  }
  res.render('login', { error: req.query.error || null, logout: req.query.logout || null });
});

/**
 * POST /login
 * Jenis: async arrow function callback
 * Proses login: validasi input → query DB → bcrypt.compare → set session → redirect.
 * Jika gagal di tahap manapun, redirect ke /login?error=1.
 * Setelah login berhasil, mencatat log aktivitas ke tb_log_aktivitas.
 */
router.post('/login', async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) return res.redirect('/login?error=1');
  if (username.length > 50 || password.length > 100) return res.redirect('/login?error=1');

  try {
    const [rows] = await db.query(
      `SELECT u.*, a.nama_area
       FROM tb_user u
       LEFT JOIN tb_area_parkir a ON u.id_area = a.id_area
       WHERE u.username = ? AND u.status_aktif = 1`,
      [username]
    );

    if (rows.length === 0) return res.redirect('/login?error=1');

    const user = rows[0];
    // Bandingkan password input dengan hash bcrypt di database
    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.redirect('/login?error=1');

    // Simpan data user ke session
    req.session.user = {
      id: user.id_user,
      username: user.username,
      role: user.role,
      id_area: user.id_area || null,
      nama_area: user.nama_area || null
    };

    // Catat aktivitas login
    await db.query(
      'INSERT INTO tb_log_aktivitas (id_user, aktivitas) VALUES (?, ?)',
      [user.id_user, 'Login ke sistem']
    );

    if (user.role === 'admin')   return res.redirect('/admin/users?success=login');
    if (user.role === 'petugas') return res.redirect('/petugas/masuk?success=login');
    if (user.role === 'owner')   return res.redirect('/owner/laporan?success=login');

    res.redirect('/login');
  } catch (err) {
    console.error('Login error:', err);
    res.redirect('/login?error=1');
  }
});

/**
 * POST /logout
 * Jenis: async arrow function callback
 * Catat log aktivitas logout, lalu hancurkan session dan redirect ke halaman login.
 */
router.post('/logout', async (req, res) => {
  if (req.session.user) {
    try {
      await db.query(
        'INSERT INTO tb_log_aktivitas (id_user, aktivitas) VALUES (?, ?)',
        [req.session.user.id, 'Logout dari sistem']
      );
    } catch (err) {
      console.error('Logout log error:', err);
    }
  }
  // Hancurkan session lalu redirect
  req.session.destroy(() => {
    res.redirect('/login?logout=1');
  });
});

/**
 * GET /forgot-password
 * Jenis: arrow function callback
 * Render halaman lupa password (form input username + nama lengkap).
 */
router.get('/forgot-password', (req, res) => {
  res.render('forgot-password', { error: req.query.error || null });
});

/**
 * POST /forgot-password
 * Jenis: async arrow function callback
 * Verifikasi username + nama lengkap.
 * Jika cocok, simpan username ke session dan redirect ke halaman set password baru.
 */
router.post('/forgot-password', async (req, res) => {
  const { username, nama_lengkap } = req.body;

  if (!username || !nama_lengkap) {
    return res.redirect('/forgot-password?error=' + encodeURIComponent('Username dan nama lengkap wajib diisi'));
  }

  try {
    const [rows] = await db.query(
      'SELECT id_user, username, nama_lengkap FROM tb_user WHERE username = ? AND nama_lengkap = ?',
      [username.trim(), nama_lengkap.trim()]
    );

    if (rows.length === 0) {
      return res.redirect('/forgot-password?error=' + encodeURIComponent('Username atau nama lengkap tidak cocok dengan data kami'));
    }

    // Simpan username ke session untuk verifikasi di step berikutnya
    req.session.resetUser = {
      username: rows[0].username,
      id_user: rows[0].id_user
    };

    res.redirect('/reset-password');
  } catch (err) {
    console.error('Forgot password error:', err);
    res.redirect('/forgot-password?error=' + encodeURIComponent('Terjadi kesalahan sistem'));
  }
});

/**
 * GET /reset-password
 * Jenis: arrow function callback
 * Render halaman set password baru.
 * Hanya bisa diakses jika sudah verifikasi di /forgot-password.
 */
router.get('/reset-password', (req, res) => {
  // Jika ada flag sukses, tampilkan alert dan hapus session
  if (req.session.resetSuccess) {
    delete req.session.resetSuccess;
    delete req.session.resetUser;
    return res.render('reset-password', { 
      username: null,
      error: null,
      success: true
    });
  }

  if (!req.session.resetUser) {
    return res.redirect('/forgot-password');
  }
  res.render('reset-password', { 
    username: req.session.resetUser.username,
    error: req.query.error || null,
    success: req.query.success || null
  });
});

/**
 * POST /reset-password
 * Jenis: async arrow function callback
 * Update password baru ke database.
 * Password di-hash dengan bcrypt sebelum disimpan.
 */
router.post('/reset-password', async (req, res) => {
  if (!req.session.resetUser) {
    return res.redirect('/forgot-password');
  }

  const { password, confirm_password } = req.body;

  if (!password || !confirm_password) {
    return res.redirect('/reset-password?error=' + encodeURIComponent('Semua field wajib diisi'));
  }

  if (password.length < 6) {
    return res.redirect('/reset-password?error=' + encodeURIComponent('Password minimal 6 karakter'));
  }

  if (password.length > 100) {
    return res.redirect('/reset-password?error=' + encodeURIComponent('Password maksimal 100 karakter'));
  }

  if (password !== confirm_password) {
    return res.redirect('/reset-password?error=' + encodeURIComponent('Password dan konfirmasi password tidak cocok'));
  }

  try {
    // Hash password baru
    const hashedPassword = await bcrypt.hash(password, 10);

    // Update password di database
    await db.query(
      'UPDATE tb_user SET password = ? WHERE id_user = ?',
      [hashedPassword, req.session.resetUser.id_user]
    );

    // Log aktivitas
    await db.query(
      'INSERT INTO tb_log_aktivitas (id_user, aktivitas) VALUES (?, ?)',
      [req.session.resetUser.id_user, 'Reset password melalui lupa password']
    );

    // Simpan flag sukses ke session untuk ditampilkan di halaman reset-password
    req.session.resetSuccess = true;

    // Redirect ke halaman reset-password dengan parameter sukses
    res.redirect('/reset-password?success=1');
  } catch (err) {
    console.error('Reset password error:', err);
    res.redirect('/reset-password?error=' + encodeURIComponent('Gagal mereset password'));
  }
});

module.exports = router;
