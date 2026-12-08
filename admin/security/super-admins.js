const client = window.supabase?.createClient(window.SUPABASE_CONFIG?.url, window.SUPABASE_CONFIG?.publishableKey);
const message = document.querySelector('#security-message');
const form = document.querySelector('#privileged-form');

function setMessage(text, isError = false) {
  message.textContent = text;
  message.dataset.state = isError ? 'error' : 'success';
}

async function request(path, options = {}) {
  const { data: { session } } = await client.auth.getSession();
  if (!session) throw new Error('Sesi login tidak ditemukan. Masuk kembali.');
  const response = await fetch(path, {
    ...options,
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json', ...options.headers }
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Permintaan gagal');
  return result;
}

function renderRows(target, rows, render) {
  target.replaceChildren(...(rows.length ? rows.map(render) : [Object.assign(document.createElement('p'), { textContent: 'Belum ada data.' })]));
}

function card(lines) {
  const article = document.createElement('article');
  article.className = 'admin-list-item';
  for (const line of lines) {
    const span = document.createElement('span');
    span.textContent = line || '—';
    article.append(span);
  }
  return article;
}

async function load() {
  const [users, superAdmins] = await Promise.all([
    request('/api/admin/users?page=1&perPage=100'),
    request('/api/admin/super-admins')
  ]);
  const select = form.elements.targetUserId;
  const candidates = users.users.filter((user) => user.profile?.account_status === 'active' && !user.roles.some((role) => role.name === 'super_admin'));
  select.replaceChildren(new Option('Pilih akun aktif', ''), ...candidates.map((user) => new Option(`${user.profile?.full_name || 'Tanpa nama'} (${user.email})`, user.id)));
  renderRows(document.querySelector('#super-admin-list'), superAdmins.users, (user) => card([user.full_name, user.email, user.status]));
  renderRows(document.querySelector('#super-admin-history'), superAdmins.history, (item) => card([item.action, `${item.details?.target_name || ''} ${item.details?.target_email || ''}`.trim(), new Date(item.created_at).toLocaleString('id-ID') ]));
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const values = new FormData(form);
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await request('/api/admin/super-admins', {
      method: 'POST',
      body: JSON.stringify({ targetUserId: values.get('targetUserId'), action: values.get('action'), password: values.get('password') })
    });
    form.elements.password.value = '';
    setMessage('Perubahan role Super Admin berhasil dicatat.');
    await load();
  } catch (error) {
    setMessage(error.message, true);
  } finally {
    button.disabled = false;
  }
});

document.querySelector('#logout-button').addEventListener('click', () => client.auth.signOut().then(() => { window.location.href = '/admin/'; }));

if (!client) setMessage('Supabase belum termuat.', true);
else client.auth.getSession().then(async ({ data: { session } }) => {
  if (!session) return window.location.replace('/admin/');
  try { await load(); } catch (error) { setMessage(error.message, true); }
});
