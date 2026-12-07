const client = window.supabase?.createClient(window.SUPABASE_CONFIG?.url, window.SUPABASE_CONFIG?.publishableKey);
const loginPanel = document.querySelector('#login-panel');
const dashboardPanel = document.querySelector('#dashboard-panel');
const loginMessage = document.querySelector('#login-message');
const dashboardMessage = document.querySelector('#dashboard-message');
const logoutButton = document.querySelector('#logout-button');
const userLabel = document.querySelector('#admin-user');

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
  const { data: { user } } = await client.auth.getUser();
  if (!user) return setMessage(dashboardMessage, 'Sesi login tidak ditemukan.', true);
  const { error } = await client.from('membership_applications').update({
    status, reviewed_by: user.id, reviewed_at: new Date().toISOString()
  }).eq('id', id).eq('status', 'pending');
  if (error) return setMessage(dashboardMessage, 'Pembaruan verifikasi gagal. Periksa hak akses dan coba kembali.', true);
  setMessage(dashboardMessage, status === 'approved' ? 'Minat telah ditindaklanjuti. Ini bukan penetapan status kader.' : 'Minat telah ditolak.');
  await refreshLists();
}

async function refreshLists() {
  const [news, events, applications] = await Promise.all([
    client.from('news').select('title, summary, status').order('created_at', { ascending: false }).limit(10),
    client.from('events').select('title, location, status').order('starts_at', { ascending: false }).limit(10),
    client.from('membership_applications').select('id, full_name, email, phone, university, study_program, created_at').eq('status', 'pending').order('created_at').limit(50)
  ]);
  if (news.error || events.error || applications.error) {
    setMessage(dashboardMessage, 'Sebagian data gagal dimuat. Pastikan schema terbaru berhasil diterapkan dan role akun sesuai.', true);
    return;
  }
  const newsList = document.querySelector('#admin-news-list');
  const eventList = document.querySelector('#admin-events-list');
  newsList.replaceChildren(...(news.data.length ? news.data.map((item) => safeCard(item.title, item.summary, item.status)) : [safeCard('Belum ada berita', 'Simpan berita pertama melalui formulir.', 'Kosong')]));
  eventList.replaceChildren(...(events.data.length ? events.data.map((item) => safeCard(item.title, item.location, item.status)) : [safeCard('Belum ada agenda', 'Simpan agenda pertama melalui formulir.', 'Kosong')]));
  renderApplications(applications.data);
}

async function showDashboard(session) {
  if (!session) {
    loginPanel.hidden = false;
    dashboardPanel.hidden = true;
    logoutButton.hidden = true;
    userLabel.textContent = '';
    return;
  }

  const { data: assignments, error } = await client.from('user_roles').select('roles(name)').eq('user_id', session.user.id);
  const allowedRoles = ['super_admin', 'ketua_umum', 'sekretaris_umum', 'admin_konten', 'pengurus_bidang'];
  const canManageContent = !error && assignments?.some((assignment) => allowedRoles.includes(assignment.roles?.name));

  loginPanel.hidden = !error && canManageContent;
  dashboardPanel.hidden = !canManageContent;
  logoutButton.hidden = false;
  userLabel.textContent = session.user.email || '';

  if (error) setMessage(loginMessage, 'Hak akses belum dapat diverifikasi. Pastikan skema Supabase sudah diterapkan.', true);
  else if (!canManageContent) setMessage(loginMessage, 'Akun ini belum memiliki hak akses dashboard pengurus.', true);
  else await refreshLists();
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
