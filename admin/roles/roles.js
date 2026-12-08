const client = window.supabase?.createClient(window.SUPABASE_CONFIG?.url, window.SUPABASE_CONFIG?.publishableKey);
const message = document.querySelector('#role-message');
let roles = [];
let permissions = [];

function notify(text, error = false) { message.textContent = text; message.dataset.state = error ? 'error' : 'success'; }
async function api(path, options = {}) {
  const { data: { session } } = await client.auth.getSession();
  if (!session) throw new Error('Sesi berakhir. Masuk kembali.');
  const response = await fetch(path, { ...options, headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' } });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'Permintaan gagal');
  return body;
}

async function load() {
  const data = await api('/api/admin/roles');
  roles = data.roles;
  permissions = data.permissions;
  render();
}
function render() {
  const list = document.querySelector('#roles-list');
  list.replaceChildren(...roles.map((role) => {
    const card = document.createElement('section'); card.className = 'role-card';
    const title = document.createElement('h2'); title.textContent = `${role.name} · ${role.userCount} pengguna`;
    const name = document.createElement('input'); name.value = role.name; name.maxLength = 50; name.setAttribute('aria-label', `Nama role ${role.name}`);
    const description = document.createElement('input'); description.value = role.description || ''; description.maxLength = 500; description.placeholder = 'Deskripsi'; description.setAttribute('aria-label', `Deskripsi role ${role.name}`);
    card.append(title, name, description);
    const checks = document.createElement('div'); checks.className = 'permission-checks';
    for (const permission of permissions) {
      const label = document.createElement('label');
      const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.value = permission.id; checkbox.checked = role.permissionIds.includes(permission.id); checkbox.disabled = role.name === 'super_admin';
      const span = document.createElement('span'); span.textContent = `${permission.code} — ${permission.description}`;
      label.append(checkbox, span); checks.append(label);
    }
    card.append(checks);
    if (role.name !== 'super_admin') {
      const save = document.createElement('button'); save.type = 'button'; save.className = 'button admin-submit'; save.textContent = 'Simpan role';
      save.addEventListener('click', async () => {
        try {
          await api('/api/admin/roles', { method: 'PATCH', body: JSON.stringify({ id: role.id, name: name.value, description: description.value }) });
          await api('/api/admin/roles', { method: 'PATCH', body: JSON.stringify({ id: role.id, permissionIds: [...checks.querySelectorAll(':checked')].map((input) => Number(input.value)) }) });
          notify('Role diperbarui.'); await load();
        } catch (error) { notify(error.message, true); }
      });
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'application-review'; remove.textContent = 'Hapus role';
      remove.addEventListener('click', async () => {
        if (!window.confirm(`Hapus role ${role.name}?`)) return;
        try { await api(`/api/admin/roles?id=${role.id}`, { method: 'DELETE' }); notify('Role dihapus.'); await load(); }
        catch (error) { notify(error.message, true); }
      });
      card.append(save, remove);
    }
    return card;
  }));
  const permissionList = document.querySelector('#permissions-list');
  permissionList.replaceChildren(...permissions.map((permission) => {
    const row = document.createElement('article'); row.className = 'admin-list-item';
    const code = document.createElement('strong'); code.textContent = permission.code;
    const description = document.createElement('span'); description.textContent = permission.description;
    row.append(code, description); return row;
  }));
}

document.querySelector('#role-create').addEventListener('submit', async (event) => {
  event.preventDefault(); const data = new FormData(event.currentTarget);
  try { await api('/api/admin/roles', { method: 'POST', body: JSON.stringify({ name: data.get('name'), description: data.get('description') }) }); event.currentTarget.reset(); notify('Role dibuat.'); await load(); }
  catch (error) { notify(error.message, true); }
});
document.querySelector('#permission-create').addEventListener('submit', async (event) => {
  event.preventDefault(); const data = new FormData(event.currentTarget);
  try { await api('/api/admin/roles', { method: 'PATCH', body: JSON.stringify({ permissionCode: data.get('code'), permissionDescription: data.get('description') }) }); event.currentTarget.reset(); notify('Permission ditambahkan.'); await load(); }
  catch (error) { notify(error.message, true); }
});
document.querySelector('#logout-button').addEventListener('click', () => client.auth.signOut().then(() => window.location.replace('/admin/')));
if (!client) notify('Supabase belum tersedia.', true);
else client.auth.getSession().then(({ data: { session } }) => {
  if (!session) return window.location.replace('/admin/');
  load().catch((error) => notify(error.message, true));
});
