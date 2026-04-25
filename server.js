const express = require('express');
const bodyParser = require('body-parser');
const session = require('express-session');
const path = require('path');

const app = express();

// View engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Static files
app.use(express.static(path.join(__dirname, 'public')));

// Session
app.use(session({
  secret: 'parkir_ukk_secret',
  resave: false,
  saveUninitialized: false
}));

// Body parser
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());

// Routes
app.use('/', require('./routes/auth'));
app.use('/admin', require('./routes/admin'));
const { router: petugasRouter } = require('./routes/petugas');
app.use('/petugas', petugasRouter);
app.use('/owner', require('./routes/owner'));

// Error handler 403
app.use((err, req, res, next) => {
  if (err.status === 403) {
    return res.status(403).render('403');
  }
  next(err);
});

// Error handler 500 (harus sebelum 404, dan harus 4 parameter)
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).render('500');
});

// Error handler 404 (paling bawah, tanpa parameter err)
app.use((req, res) => {
  res.status(404).render('404');
});

// Start server
app.listen(3000, () => {
  console.log('Server berjalan di http://localhost:3000');
});
