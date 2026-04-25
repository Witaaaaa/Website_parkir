/**
 * middleware/auth.js
 * Middleware autentikasi dan otorisasi berbasis session.
 */

/**
 * requireAuth(role)
 * Jenis: regular function declaration yang mengembalikan arrow function middleware.
 *
 * @param {string} role - Role yang diizinkan mengakses route ('admin', 'petugas', 'owner')
 * @returns {Function} Arrow function middleware Express (req, res, next)
 *
 * Cara kerja:
 * - Jika session tidak ada → redirect ke /login
 * - Jika role user tidak sesuai → render halaman 403
 * - Jika lolos → lanjut ke handler berikutnya (next)
 */
function requireAuth(role) {
  return (req, res, next) => {
    if (!req.session.user) return res.redirect('/login');
    if (role && req.session.user.role !== role) return res.status(403).render('403');
    next();
  };
}

module.exports = requireAuth;
