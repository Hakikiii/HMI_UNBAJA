const client = window.supabase?.createClient(window.SUPABASE_CONFIG?.url, window.SUPABASE_CONFIG?.publishableKey);
const form = document.querySelector('#application-form');
const message = document.querySelector('#application-message');
const submitButton = form.querySelector('button[type="submit"]');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  if (!client) {
    message.textContent = 'Layanan belum tersedia. Silakan coba kembali nanti.';
    message.dataset.state = 'error';
    return;
  }

  submitButton.disabled = true;
  message.textContent = 'Mengirim formulir...';
  message.dataset.state = '';
  const values = new FormData(form);
  const { error } = await client.from('membership_applications').insert({
    full_name: String(values.get('full_name')).trim(),
    email: String(values.get('email')).trim().toLowerCase(),
    phone: String(values.get('phone')).trim(),
    university: String(values.get('university')).trim(),
    study_program: String(values.get('study_program')).trim(),
    message: String(values.get('message')).trim()
  });

  submitButton.disabled = false;
  if (error) {
    message.textContent = error.code === '23505'
      ? 'Email tersebut sudah pernah mengirim minat. Hubungi pengurus untuk tindak lanjut.'
      : 'Formulir gagal dikirim. Periksa isian dan coba kembali.';
    message.dataset.state = 'error';
    return;
  }

  form.reset();
  message.textContent = 'Minat berhasil dikirim. Pengurus akan memverifikasi dan menghubungi Anda.';
  message.dataset.state = 'success';
});
