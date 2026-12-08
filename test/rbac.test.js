import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('Users API gates reads and writes with server permissions and excludes Super Admin assignment', async () => {
  const source = await read('api/admin/users.js');
  assert.match(source, /authorize\(req, res, 'users\.view'\)/);
  assert.match(source, /authorize\(req, res, 'users\.create'\)/);
  assert.match(source, /role\.name === 'super_admin'[\s\S]*?403/);
  assert.match(source, /email_confirmed_at/);
  assert.doesNotMatch(source, /password|service_role_key/i);
});

test('Super Admin endpoint requires dedicated permission and reauthentication', async () => {
  const source = await read('api/admin/super-admins.js');
  assert.match(source, /users\.super_admin\.assign/);
  assert.match(source, /signInWithPassword/);
  assert.match(source, /targetUserId === context\.user\.id/);
  assert.match(source, /change_super_admin_role/);
});

test('Invitation completion requires confirmed email and remains idempotent', async () => {
  const sql = await read('supabase/rbac.sql');
  assert.match(sql, /email_confirmed_at/);
  assert.match(sql, /confirmation_time is null then raise exception 'email_not_confirmed'/i);
  assert.match(sql, /accepted_at = coalesce\(accepted_at, confirmation_time\)/i);
  assert.match(sql, /on conflict do nothing/i);
  assert.match(sql, /status = 'accepted'/i);
  assert.match(sql, /change_super_admin_role[\s\S]*pg_advisory_xact_lock/i);
});

test('GET detail endpoint does not return auth secrets', async () => {
  const source = await read('api/admin/users/[id].js');
  assert.match(source, /authorize\(req, res, 'users\.view'\)/);
  assert.match(source, /email_confirmed_at/);
  assert.doesNotMatch(source, /password_hash|access_token|refresh_token|service_role_key/i);
});

test('Dashboard access and navigation derive from permissions, not fixed role names', async () => {
  const source = await read('admin/admin.js');
  assert.match(source, /permissions\.has\('dashboard\.view'\)/);
  assert.match(source, /data-permission/);
  assert.doesNotMatch(source, /allowedRoles|const allowedRoles/);
});

test('Admin Content receives only dashboard and news permissions in migration', async () => {
  const sql = await read('supabase/rbac.sql');
  assert.match(sql, /values \('admin_content'/);
  assert.match(sql, /p\.code not in \('dashboard\.view','news\.view','news\.create','news\.update','news\.delete','news\.publish'\)/);
  assert.match(sql, /where r\.name = 'admin_content' on conflict do nothing/);
  assert.doesNotMatch(sql, /where r\.name = 'admin_content'[\s\S]{0,300}finance\.view/);
});

test('User role visibility remains own-row only in original schema policy', async () => {
  const sql = await read('supabase/schema.sql');
  assert.match(sql, /User roles are readable by owner or super admins[\s\S]*user_id = \(select auth\.uid\(\)\)/);
});

test('RBAC policy migration can be re-run and publishing requires its permission', async () => {
  const sql = await read('supabase/rbac.sql');
  assert.match(sql, /drop policy if exists "News readers can read all news"/);
  assert.match(sql, /drop policy if exists "Event readers can read all events"/);
  assert.match(sql, /status <> 'published' or public\.has_permission\('news\.publish'\)/);
});

test('Invitation creation requires both user-create and invitation-manage permissions', async () => {
  const source = await read('api/admin/users.js');
  assert.match(source, /authorize\(req, res, 'users\.create'\)/);
  assert.match(source, /required_permission: 'invitations\.manage'/);
  assert.doesNotMatch(source, /isSuperAdmin\(/);
});
