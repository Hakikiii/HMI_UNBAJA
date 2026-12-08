const client = window.supabase?.createClient(window.SUPABASE_CONFIG?.url, window.SUPABASE_CONFIG?.publishableKey);
const message = document.querySelector('#users-message');
let page = 1;
let total = 0;
let users = [];
let roles = [];
let invitationPage = 1;
let invitationTotal = 0;
let invitations = [];
function notify(text, error = false) { message.textContent = text; message.dataset.state = error ? 'error' : 'success'; }
async function api(path, options = {}) {
  const { data: { session } } = await client.auth.getSession();
  if (!session) throw new Error('Sesi berakhir. Masuk kembali.');
  const response = await fetch(path, { ...options, headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' } });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'Permintaan gagal');
  return body;
}
function render() {
  const list = document.querySelector('#users-list');
  list.replaceChildren(...(users.length ? users.map((user) => {
    const row = document.createElement('article'); row.className = 'user-row';
    const heading = document.createElement('strong'); heading.textContent = user.full_name || 'Nama belum diatur';
    const email = document.createElement('span'); email.textContent = user.email || '';
    const roleNames = document.createElement('span'); roleNames.textContent = user.roles.map((role) => role.name).join(', ') || 'Belum ada role';
    const account = document.createElement('span'); account.textContent = user.account_status;
    const created = document.createElement('span'); created.textContent = user.created_at ? new Date(user.created_at).toLocaleDateString('id-ID') : '—';
    row.append(heading, email, roleNames, account, created);
    const statusSelect = document.createElement('select');
    for (const value of ['active', 'inactive', 'pending']) statusSelect.add(new Option(value, value, false, value === user.account_status));
    const statusUpdate = document.createElement('button'); statusUpdate.className = 'application-review'; statusUpdate.textContent = 'Simpan status';
    statusUpdate.addEventListener('click', async () => { try { await api('/api/admin/user', { method: 'PATCH', body: JSON.stringify({ userId: user.user_id, accountStatus: statusSelect.value }) }); notify('Status akun diperbarui.'); await loadUsers(); } catch (error) { notify(error.message, true); } });
    const details = document.createElement('button'); details.className = 'application-review'; details.textContent = 'Detail';
    details.addEventListener('click', async () => { try { const result = await api(`/api/admin/users/${encodeURIComponent(user.user_id)}`); notify(`${result.full_name} · ${result.email} · ${result.account_status} · dibuat ${new Date(result.created_at).toLocaleString('id-ID')}`); } catch (error) { notify(error.message, true); } });
    const roleSelect = document.createElement('select'); roleSelect.multiple = true; roleSelect.setAttribute('aria-label', `Role ${user.email}`);
    for (const role of roles.filter((item) => item.name !== 'super_admin')) roleSelect.add(new Option(role.name, role.id, false, user.roles.some((assigned) => assigned.id === role.id)));
    const roleUpdate = document.createElement('button'); roleUpdate.className = 'application-review'; roleUpdate.textContent = 'Simpan role';
    roleUpdate.addEventListener('click', async () => { try { await api('/api/admin/user', { method: 'PATCH', body: JSON.stringify({ userId: user.user_id, roleIds: [...roleSelect.selectedOptions].map((option) => Number(option.value)) }) }); notify('Role pengguna diperbarui.'); await loadUsers(); } catch (error) { notify(error.message, true); } });
    row.append(roleSelect, roleUpdate, statusSelect, statusUpdate, details);
    if (user.roles.some((role) => role.name === 'super_admin')) {
      const privileged = document.createElement('a'); privileged.className = 'application-review'; privileged.href = '/admin/security/super-admins/'; privileged.textContent = 'Kelola Super Admin'; row.append(privileged);
    }
    return row;
  }) : [Object.assign(document.createElement('p'), { textContent: 'Tidak ada pengguna yang cocok.' })]));
  document.querySelector('#page-label').textContent = `Halaman ${page} · ${total} pengguna`;
  document.querySelector('#previous-page').disabled = page <= 1;
  document.querySelector('#next-page').disabled = page * 25 >= total;
}
async function loadInvitations() {
  const params = new URLSearchParams({ page: invitationPage, perPage: 25 });
  const search = document.querySelector('#search-invitations').value.trim();
  const status = document.querySelector('#filter-invitation-status').value;
  if (search) params.set('search', search);
  if (status) params.set('status', status);
  const data = await api(`/api/admin/invitations?${params}`);
  invitations = data.invitations;
  invitationTotal = data.total;
  const list = document.querySelector('#invitations-list');
  list.replaceChildren(...(invitations.length ? invitations.map((invitation) => {
    const row = document.createElement('article'); row.className = 'user-row invitation-row';
    for (const value of [invitation.full_name, invitation.email, invitation.role?.name, invitation.status, new Date(invitation.created_at).toLocaleDateString('id-ID'), invitation.accepted_at ? new Date(invitation.accepted_at).toLocaleDateString('id-ID') : '—']) {
      const span = document.createElement('span'); span.textContent = value || '—'; row.append(span);
    }
    if (invitation.user_id && invitation.status === 'accepted' && invitation.email_confirmed_at) {
      const reconcile = document.createElement('button'); reconcile.className = 'application-review'; reconcile.textContent = 'Sinkronkan akun';
      reconcile.addEventListener('click', async () => { try { await api('/api/admin/reconcile-invitation', { method: 'POST', body: JSON.stringify({ userId: invitation.user_id }) }); notify('Undangan accepted dan profil disinkronkan.'); await Promise.all([loadInvitations(), loadUsers()]); } catch (error) { notify(error.message, true); } });
      row.append(reconcile);
    }
    if (!invitation.user_id && ['pending', 'sent', 'failed'].includes(invitation.status)) {
      const resend = document.createElement('button'); resend.className = 'application-review'; resend.textContent = invitation.status === 'failed' ? 'Coba kembali' : 'Kirim ulang';
      resend.addEventListener('click', async () => { try { await api('/api/admin/invitation', { method: 'POST', body: JSON.stringify({ id: invitation.id }) }); notify('Undangan terkirim.'); await loadInvitations(); } catch (error) { notify(error.message, true); await loadInvitations(); } });
      const cancel = document.createElement('button'); cancel.className = 'application-review'; cancel.textContent = 'Batalkan';
      cancel.addEventListener('click', async () => { if (!confirm(`Batalkan undangan untuk ${invitation.email}?`)) return; try { await api(`/api/admin/invitation?id=${encodeURIComponent(invitation.id)}`, { method: 'DELETE' }); notify('Undangan dibatalkan.'); await loadInvitations(); } catch (error) { notify(error.message, true); } });
      row.append(resend, cancel);
    }
    if (invitation.status === 'failed' && !invitation.user_id) {
      const remove = document.createElement('button'); remove.className = 'application-review'; remove.textContent = 'Hapus catatan';
      remove.addEventListener('click', async () => { if (!confirm(`Hapus catatan undangan ${invitation.email}?`)) return; try { await api(`/api/admin/invitation?id=${encodeURIComponent(invitation.id)}`, { method: 'DELETE' }); notify('Catatan dihapus.'); await loadInvitations(); } catch (error) { notify(error.message, true); } });
      row.append(remove);
    }
    return row;
  }) : [Object.assign(document.createElement('p'), { textContent: 'Tidak ada undangan.' })]));
  document.querySelector('#invitation-page-label').textContent = `Halaman ${invitationPage} · ${invitationTotal} undangan`;
  document.querySelector('#previous-invitation-page').disabled = invitationPage <= 1;
  document.querySelector('#next-invitation-page').disabled = invitationPage * 25 >= invitationTotal;
}
async function loadUsers() {
  const params = new URLSearchParams({ page, perPage: 25 });
  const search = document.querySelector('#search-users').value.trim();
  const role = document.querySelector('#filter-role').value;
  const status = document.querySelector('#filter-status').value;
  if (search) params.set('search', search);
  if (role) params.set('role', role);
  if (status) params.set('status', status);
  const data = await api(`/api/admin/users?${params}`); users = data.users; total = data.total; render();
}
async function load() {
  const data = await api('/api/admin/roles'); roles = data.roles;
  const roleOptions = roles.filter((role) => role.name !== 'super_admin');
  const createRole = document.querySelector('#invite-form').elements.roleId;
  createRole.replaceChildren(...roleOptions.map((role) => new Option(role.name, role.id)));
  const filter = document.querySelector('#filter-role'); filter.replaceChildren(new Option('Semua role', '')); for (const role of roleOptions) filter.add(new Option(role.name, role.name));
  await loadUsers();
}
document.querySelector('#invite-form').addEventListener('submit', async (event) => {
  event.preventDefault(); const data = new FormData(event.currentTarget);
  try { await api('/api/admin/users', { method: 'POST', body: JSON.stringify(Object.fromEntries(data)) }); notify('Undangan terkirim.'); event.currentTarget.reset(); await loadUsers(); }
  catch (error) { notify(error.message, true); }
});
let searchTimer;
for (const id of ['search-users', 'filter-role', 'filter-status']) {
  const input = document.querySelector(`#${id}`);
  input.addEventListener(id === 'search-users' ? 'input' : 'change', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => { page = 1; loadUsers().catch((error) => notify(error.message, true)); }, id === 'search-users' ? 250 : 0);
  });
}
document.querySelector('#previous-page').addEventListener('click', () => { page--; loadUsers().catch((error) => notify(error.message, true)); });
document.querySelector('#next-page').addEventListener('click', () => { page++; loadUsers().catch((error) => notify(error.message, true)); });
document.querySelector('#users-tab').addEventListener('click', () => {
  document.querySelector('#users-panel').hidden = false; document.querySelector('#invitations-panel').hidden = true;
  document.querySelector('#users-tab').classList.add('active'); document.querySelector('#invitations-tab').classList.remove('active');
  document.querySelector('#users-tab').setAttribute('aria-selected', 'true'); document.querySelector('#invitations-tab').setAttribute('aria-selected', 'false');
});
document.querySelector('#invitations-tab').addEventListener('click', () => {
  document.querySelector('#users-panel').hidden = true; document.querySelector('#invitations-panel').hidden = false;
  document.querySelector('#users-tab').classList.remove('active'); document.querySelector('#invitations-tab').classList.add('active');
  document.querySelector('#users-tab').setAttribute('aria-selected', 'false'); document.querySelector('#invitations-tab').setAttribute('aria-selected', 'true');
});
let invitationSearchTimer;
for (const id of ['search-invitations', 'filter-invitation-status']) document.querySelector(`#${id}`).addEventListener(id === 'search-invitations' ? 'input' : 'change', () => {
  window.clearTimeout(invitationSearchTimer);
  invitationSearchTimer = window.setTimeout(() => { invitationPage = 1; loadInvitations().catch((error) => notify(error.message, true)); }, id === 'search-invitations' ? 250 : 0);
});
document.querySelector('#previous-invitation-page').addEventListener('click', () => { invitationPage--; loadInvitations().catch((error) => notify(error.message, true)); });
document.querySelector('#next-invitation-page').addEventListener('click', () => { invitationPage++; loadInvitations().catch((error) => notify(error.message, true)); });
document.querySelector('#logout-button').addEventListener('click', () => client.auth.signOut().then(() => location.replace('/admin/')));
if (!client) notify('Supabase belum tersedia.', true);
else client.auth.getSession().then(({ data: { session } }) => { if (!session) return location.replace('/admin/'); load().then(loadInvitations).catch((error) => notify(error.message, true)); });
