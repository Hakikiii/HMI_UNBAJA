const client = window.supabase?.createClient(window.SUPABASE_CONFIG?.url, window.SUPABASE_CONFIG?.publishableKey);
let page = 1;
const list = document.querySelector('#audit-list');
const message = document.querySelector('#audit-message');
async function load() {
  const { data: { session } } = await client.auth.getSession();
  if (!session) return location.replace('/admin/');
  const response = await fetch(`/api/admin/audit?page=${page}`, { headers: { Authorization: `Bearer ${session.access_token}` } });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Audit log tidak dapat dimuat');
  list.replaceChildren(...(result.logs.length ? result.logs.map((log) => {
    const row = document.createElement('article'); row.className = 'admin-list-item';
    for (const value of [log.action, `${log.entity_type} · ${log.entity_id || ''}`, log.actor_id || 'Sistem', new Date(log.created_at).toLocaleString('id-ID')]) {
      const span = document.createElement('span'); span.textContent = value; row.append(span);
    }
    return row;
  }) : [Object.assign(document.createElement('p'), { textContent: 'Belum ada aktivitas tercatat.' })]));
  document.querySelector('#page-label').textContent = `Halaman ${page}`;
  document.querySelector('#previous').disabled = page <= 1;
  document.querySelector('#next').disabled = result.logs.length < 50;
}
document.querySelector('#previous').addEventListener('click', () => { page--; load().catch((error) => { message.textContent = error.message; }); });
document.querySelector('#next').addEventListener('click', () => { page++; load().catch((error) => { message.textContent = error.message; }); });
document.querySelector('#logout-button').addEventListener('click', () => client.auth.signOut().then(() => location.replace('/admin/')));
if (client) load().catch((error) => { message.textContent = error.message; message.dataset.state = 'error'; });
else message.textContent = 'Supabase belum tersedia.';
