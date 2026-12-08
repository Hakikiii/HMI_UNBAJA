import { audit, authorize, clients, isSuperAdmin, respond, validUuid } from '../_lib/security.js';

async function activeSuperAdmins(admin, roleId) {
  const { data: assignments, error } = await admin.from('user_roles').select('user_id').eq('role_id', roleId);
  if (error) throw error;
  if (!assignments.length) return [];
  const ids = assignments.map((row) => row.user_id);
  const { data: profiles, error: profileError } = await admin.from('profiles').select('id, full_name, account_status').in('id', ids);
  if (profileError) throw profileError;
  const { data: authUsers, error: authError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (authError) throw authError;
  const users = new Map(authUsers.users.map((user) => [user.id, user]));
  return profiles.filter((profile) => profile.account_status === 'active' && users.has(profile.id) && !users.get(profile.id).banned_until)
    .map((profile) => ({ id: profile.id, full_name: profile.full_name, email: users.get(profile.id).email, status: profile.account_status }));
}

export default async function handler(req, res) {
  const permission = req.method === 'GET' ? 'roles.view' : 'users.super_admin.assign';
  const context = await authorize(req, res, permission);
  if (!context) return;
  if (!await isSuperAdmin(context.admin, context.user.id)) return respond(res, 403, { error: 'Only an active Super Admin can manage Super Admin access' });

  const { data: superRole, error: roleError } = await context.admin.from('roles').select('id').eq('name', 'super_admin').single();
  if (roleError || !superRole) return respond(res, 503, { error: 'Super Admin role is not initialized' });

  if (req.method === 'GET') {
    const [users, logs] = await Promise.all([
      activeSuperAdmins(context.admin, superRole.id),
      context.admin.from('activity_logs').select('id, actor_id, action, entity_id, details, created_at').eq('entity_type', 'super_admin').order('created_at', { ascending: false }).limit(50)
    ]);
    if (logs.error) return respond(res, 502, { error: 'Audit history could not be loaded' });
    return respond(res, 200, { users, history: logs.data });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return respond(res, 405, { error: 'Method not allowed' });
  }

  const { targetUserId, action, password } = req.body || {};
  if (!validUuid(targetUserId) || targetUserId === context.user.id || !['promote', 'revoke'].includes(action) || typeof password !== 'string' || password.length < 8 || password.length > 256) {
    return respond(res, 400, { error: 'Invalid target, action, or reauthentication data' });
  }
  const { auth } = clients();
  const { error: reauthError } = await auth.auth.signInWithPassword({ email: context.user.email, password });
  if (reauthError) return respond(res, 403, { error: 'Reauthentication failed' });
  const { data: profile, error: profileError } = await context.admin.from('profiles').select('id, full_name, account_status').eq('id', targetUserId).single();
  if (profileError || !profile || profile.account_status !== 'active') return respond(res, 409, { error: 'Target user must have an active account' });
  const { data: targetAuth, error: targetAuthError } = await context.admin.auth.admin.getUserById(targetUserId);
  if (targetAuthError || !targetAuth.user || targetAuth.user.banned_until) return respond(res, 409, { error: 'Target authentication account is not active' });
  const { data: existing, error: existingError } = await context.admin.from('user_roles').select('user_id').eq('user_id', targetUserId).eq('role_id', superRole.id).maybeSingle();
  if (existingError) return respond(res, 502, { error: 'Target role could not be checked' });
  if (action === 'promote' && existing) return respond(res, 409, { error: 'Target is already a Super Admin' });
  if (action === 'revoke' && !existing) return respond(res, 409, { error: 'Target is not a Super Admin' });
  if (action === 'revoke' && (await activeSuperAdmins(context.admin, superRole.id)).length <= 1) return respond(res, 409, { error: 'The last active Super Admin cannot be revoked' });

  const { error: changeError } = await context.admin.rpc('change_super_admin_role', {
    actor_user_id: context.user.id,
    target_user_id: targetUserId,
    requested_action: action
  });
  if (changeError) {
    if (changeError.message.includes('last_active_super_admin')) return respond(res, 409, { error: 'The last active Super Admin cannot be revoked' });
    if (changeError.message.includes('target_not_active')) return respond(res, 409, { error: 'Target user must have an active account' });
    if (changeError.message.includes('target_not_super_admin')) return respond(res, 409, { error: 'Target is not a Super Admin' });
    return respond(res, 502, { error: 'Super Admin role change failed' });
  }
  return respond(res, 200, { success: true });
}
