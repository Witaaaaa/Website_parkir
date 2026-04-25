/**
 * Helper script: generate bcrypt hash untuk password
 * Jalankan: node database/hash-password.js
 */
const bcrypt = require('bcrypt');

const password = process.argv[2] || 'admin123';

bcrypt.hash(password, 10).then(hash => {
  console.log(`Password: ${password}`);
  console.log(`Hash:     ${hash}`);
});
