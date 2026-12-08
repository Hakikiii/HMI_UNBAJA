const client = window.supabase?.createClient(window.SUPABASE_CONFIG?.url, window.SUPABASE_CONFIG?.publishableKey);
const loginPanel = document.querySelector('#login-panel');
const dashboardPanel = document.querySelector('#dashboard-panel');
const loginMessage = document.querySelector('#login-message');
const dashboardMessage = document.querySelector('#dashboard-message');
const logoutButton = document.querySelector('#logout-button');
const userLabel = document.querySelector('#admin-user');
let currentPermissions = new Set();

function setMessage(element, message, isError = false) {
  element.textContent = message;
  element.dataset.state = isError ? 'error' : 'success';
}

function safeCard(title, detail, status) {
  const article = document.createElement('article');
  article.className = 'admin-list-item';
  const heading = document.createElement('strong');
  heading.textContent = title;
  const description = document.createElement('span');
  description.textContent = detail || '';
  const badge = document.createElement('span');
  badge.className = 'status-badge';
  badge.textContent = status;
  article.append(heading, description, badge);
  return article;
}

function renderApplications(applications) {
  const list = document.querySelector('#applications-list');
  if (!applications.length) {
    list.replaceChildren(safeCard('Tidak ada pendaftar menunggu', 'Pendaftar baru akan muncul setelah mengirim formulir.', 'Kosong'));
    return;
  }

  list.replaceChildren(...applications.map((application) => {
    const card = safeCard(application.full_name, `${application.email} · ${application.phone} · ${application.study_program}, ${application.university}`, 'Menunggu');
    const actions = document.createElement('div');
    actions.className = 'application-actions';
    for (const [status, label] of [['approved', 'Setujui'], ['rejected', 'Tolak']]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'application-review';
      button.textContent = label;
      button.addEventListener('click', () => reviewApplication(application.id, status));
      actions.append(button);
    }
    card.append(actions);
    return card;
  }));
}

async function reviewApplication(id, status) {
  if (!currentPermissions.has('members.verify')) return setMessage(dashboardMessage, 'Akses verifikasi tidak tersedia.', true);
  const { data: { user } } = await client.auth.getUser();
  if (!user) return setMessage(dashboardMessage, 'Sesi login tidak ditemukan.', true);
  const { error } = await client.from('membership_applications').update({
    status, reviewed_by: user.id, reviewed_at: new Date().toISOString()
  }).eq('id', id).eq('status', 'pending');
  if (error) return setMessage(dashboardMessage, 'Pembaruan verifikasi gagal. Periksa hak akses dan coba kembali.', true);
  setMessage(dashboardMessage, status === 'approved' ? 'Minat telah ditindaklanjuti. Ini bukan penetapan status kader.' : 'Minat telah ditolak.');
  await refreshLists(currentPermissions);
}

async function refreshLists(permissions) {
  const tasks = [];
  if (permissions.has('news.view')) tasks.push(client.from('news').select('title, summary, status').order('created_at', { ascending: false }).limit(10).then((result) => ['news', result]));
  if (permissions.has('events.view')) tasks.push(client.from('events').select('title, location, status').order('starts_at', { ascending: false }).limit(10).then((result) => ['events', result]));
  if (permissions.has('members.verify')) tasks.push(client.from('membership_applications').select('id, full_name, email, phone, university, study_program, created_at').eq('status', 'pending').order('created_at').limit(50).then((result) => ['applications', result]));
  const results = await Promise.all(tasks);
  const failures = results.filter(([, result]) => result.error);
  if (failures.length) {
    setMessage(dashboardMessage, 'Sebagian data gagal dimuat. Periksa permission dan migration database.', true);
    return;
  }
  const data = new Map(results.map(([key, result]) => [key, result.data]));
  document.querySelector('#news-form').hidden = !permissions.has('news.create');
  document.querySelector('#event-form').hidden = !permissions.has('events.create');
  document.querySelector('[data-module="news"]').hidden = !permissions.has('news.view');
  document.querySelector('[data-module="events"]').hidden = !permissions.has('events.view');
  document.querySelector('[data-module="members"]').hidden = !permissions.has('members.verify');
  if (permissions.has('news.view')) {
    const news = data.get('news') || [];
    document.querySelector('#admin-news-list').replaceChildren(...(news.length ? news.map((item) => safeCard(item.title, item.summary, item.status)) : [safeCard('Belum ada berita', 'Simpan berita pertama melalui formulir.', 'Kosong')]));
  }
  if (permissions.has('events.view')) {
    const events = data.get('events') || [];
    document.querySelector('#admin-events-list').replaceChildren(...(events.length ? events.map((item) => safeCard(item.title, item.location, item.status)) : [safeCard('Belum ada agenda', 'Simpan agenda pertama melalui formulir.', 'Kosong')]));
  }
  if (permissions.has('members.verify')) renderApplications(data.get('applications') || []);
}

async function showDashboard(session) {
  if (!session) {
    loginPanel.hidden = false;
    dashboardPanel.hidden = true;
    logoutButton.hidden = true;
    userLabel.textContent = '';
    return;
  }

  const { data: permissionRows, error } = await client.from('user_roles')
    .select('roles(id, name, role_permissions(permissions(code)))')
    .eq('user_id', session.user.id);
  if (error) {
    loginPanel.hidden = false;
    dashboardPanel.hidden = true;
    logoutButton.hidden = false;
    setMessage(loginMessage, 'Hak akses belum dapat diverifikasi. Pastikan migration RBAC sudah diterapkan.', true);
    return;
  }

  const permissions = new Set(permissionRows?.flatMap((row) => row.roles?.role_permissions?.map((item) => item.permissions?.code) || []) || []);
  currentPermissions = permissions;
  const canViewDashboard = permissions.has('dashboard.view');
  loginPanel.hidden = canViewDashboard;
  dashboardPanel.hidden = !canViewDashboard;
  logoutButton.hidden = false;
  userLabel.textContent = session.user.email || '';
  document.querySelectorAll('[data-super-admin]').forEach((link) => { link.hidden = !permissions.has('users.super_admin.assign'); });
  document.querySelectorAll('[data-permission]').forEach((link) => { link.hidden = !permissions.has(link.dataset.permission); });
  document.querySelectorAll('[data-permission-any]').forEach((link) => { link.hidden = !link.dataset.permissionAny.split(',').some((permission) => permissions.has(permission)); });
  if (!canViewDashboard) setMessage(loginMessage, 'Akun ini belum memiliki permission dashboard.view.', true);
  else await refreshLists(permissions);
}

if (!client) {
  setMessage(loginMessage, 'Supabase belum termuat. Periksa koneksi jaringan dan konfigurasi.', true);
} else {
  document.querySelector('#login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const { error } = await client.auth.signInWithPassword({ email: form.get('email'), password: form.get('password') });
    if (error) {
      setMessage(loginMessage, 'Login gagal. Periksa email dan password, lalu coba lagi.', true);
      return;
    }
    setMessage(loginMessage, 'Login berhasil.');
  });

  logoutButton.addEventListener('click', async () => {
    const { error } = await client.auth.signOut();
    if (error) setMessage(dashboardMessage, 'Logout gagal. Coba lagi.', true);
  });

  document.querySelector('#news-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!currentPermissions.has('news.create')) return setMessage(dashboardMessage, 'Permission news.create tidak tersedia.', true);
    const form = new FormData(event.currentTarget);
    const { data: { user } } = await client.auth.getUser();
    if (!user) return setMessage(dashboardMessage, 'Sesi login tidak ditemukan.', true);
    const { error } = await client.from('news').insert({
      title: String(form.get('title')).trim(), slug: String(form.get('slug')).trim(),
      summary: String(form.get('summary')).trim(), body: String(form.get('body')).trim(),
      image_url: String(form.get('image_url')).trim() || null, author_id: user.id,
      author_name: user.user_metadata?.full_name || user.email, status: 'draft'
    });
    if (error) return setMessage(dashboardMessage, `Berita gagal disimpan: ${error.message}`, true);
    event.currentTarget.reset();
    setMessage(dashboardMessage, 'Draft berita berhasil disimpan.');
    await refreshLists();
  });

  document.querySelector('#event-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!currentPermissions.has('events.create')) return setMessage(dashboardMessage, 'Permission events.create tidak tersedia.', true);
    const form = new FormData(event.currentTarget);
    const { data: { user } } = await client.auth.getUser();
    if (!user) return setMessage(dashboardMessage, 'Sesi login tidak ditemukan.', true);
    const { error } = await client.from('events').insert({
      title: String(form.get('title')).trim(), slug: String(form.get('slug')).trim(),
      description: String(form.get('description')).trim(), location: String(form.get('location')).trim() || null,
      starts_at: new Date(String(form.get('starts_at'))).toISOString(), status: form.get('status'), created_by: user.id
    });
    if (error) return setMessage(dashboardMessage, `Agenda gagal disimpan: ${error.message}`, true);
    event.currentTarget.reset();
    setMessage(dashboardMessage, 'Agenda berhasil disimpan.');
    await refreshLists();
  });

  client.auth.onAuthStateChange((_event, session) => {
    window.setTimeout(() => {
      showDashboard(session).catch(() => setMessage(dashboardMessage, 'Dashboard gagal dimuat. Muat ulang halaman.', true));
    }, 0);
  });
  client.auth.getSession().then(({ data: { session } }) => showDashboard(session)).catch(() => setMessage(loginMessage, 'Sesi gagal diperiksa. Muat ulang halaman.', true));
}
