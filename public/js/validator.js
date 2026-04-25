/**
 * public/js/validator.js
 * Validasi form sisi client (browser) untuk Sistem Parkir UKK.
 * Menggunakan SweetAlert2 untuk menampilkan pesan error.
 * Semua fungsi di file ini adalah regular function declaration.
 */

/**
 * validateUsername(value)
 * Jenis: regular function declaration
 * Validasi input username: tidak boleh kosong dan maksimal 10 karakter.
 *
 * @param {string} value - Nilai username yang akan divalidasi
 * @returns {{ valid: boolean, message?: string }}
 */
function validateUsername(value) {
  if (!value || value.trim() === '') {
    return { valid: false, message: 'Username tidak boleh kosong.' };
  }
  if (value.length > 10) {
    return { valid: false, message: 'Username maksimal 10 karakter.' };
  }
  return { valid: true };
}

/**
 * validateNominal(value)
 * Jenis: regular function declaration
 * Validasi input nominal tarif: harus angka dan tidak boleh negatif.
 *
 * @param {string|number} value - Nilai nominal yang akan divalidasi
 * @returns {{ valid: boolean, message?: string }}
 */
function validateNominal(value) {
  const num = parseFloat(value);
  if (isNaN(num)) {
    return { valid: false, message: 'Nominal harus berupa angka.' };
  }
  if (num < 0) {
    return { valid: false, message: 'Nominal tidak boleh negatif.' };
  }
  return { valid: true };
}

/**
 * validateKapasitas(value)
 * Jenis: regular function declaration
 * Validasi input kapasitas area: harus angka dan minimal 1.
 *
 * @param {string|number} value - Nilai kapasitas yang akan divalidasi
 * @returns {{ valid: boolean, message?: string }}
 */
function validateKapasitas(value) {
  const num = parseInt(value, 10);
  if (isNaN(num)) {
    return { valid: false, message: 'Kapasitas harus berupa angka.' };
  }
  if (num < 1) {
    return { valid: false, message: 'Kapasitas minimal 1.' };
  }
  return { valid: true };
}

/**
 * showError(message)
 * Jenis: regular function declaration
 * Tampilkan pesan error menggunakan SweetAlert2.
 * Fallback ke alert() bawaan browser jika SweetAlert2 tidak tersedia.
 *
 * @param {string} message - Pesan error yang akan ditampilkan
 */
function showError(message) {
  if (typeof Swal !== 'undefined') {
    Swal.fire({
      icon: 'error',
      title: 'Validasi Gagal',
      text: message,
      confirmButtonColor: '#f3b61f',
      confirmButtonText: 'OK'
    });
  } else {
    alert(message);
  }
}

/**
 * Event listener DOMContentLoaded
 * Jenis: anonymous function sebagai callback event listener
 * Dijalankan setelah DOM selesai dimuat.
 * Attach validasi submit ke form berdasarkan class CSS:
 * - .validate-user  → validasi username
 * - .validate-tarif → validasi nominal tarif
 * - .validate-area  → validasi kapasitas area
 */
document.addEventListener('DOMContentLoaded', function () {

  // Validasi form user: cek username sebelum submit
  document.querySelectorAll('form.validate-user').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      const usernameInput = form.querySelector('input[name="username"]');
      if (usernameInput) {
        const result = validateUsername(usernameInput.value);
        if (!result.valid) {
          e.preventDefault(); // Hentikan pengiriman form
          showError(result.message);
          return;
        }
      }
    });
  });

  // Validasi form tarif: cek nominal sebelum submit
  document.querySelectorAll('form.validate-tarif').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      const nominalInput = form.querySelector('input[name="nominal"]');
      if (nominalInput) {
        const result = validateNominal(nominalInput.value);
        if (!result.valid) {
          e.preventDefault();
          showError(result.message);
          return;
        }
      }
    });
  });

  // Validasi form area: cek kapasitas sebelum submit
  document.querySelectorAll('form.validate-area').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      const kapasitasInput = form.querySelector('input[name="kapasitas"]');
      if (kapasitasInput) {
        const result = validateKapasitas(kapasitasInput.value);
        if (!result.valid) {
          e.preventDefault();
          showError(result.message);
          return;
        }
      }
    });
  });
});

// Export fungsi untuk unit testing di lingkungan Node.js
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { validateUsername, validateNominal, validateKapasitas };
}
