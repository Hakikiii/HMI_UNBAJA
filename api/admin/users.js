import { authorize, method, respond } from '../_lib/security.js';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const context = await authorize(req, res, 'users.view');
    if (!context) return;
    const page = Math.max(1, Math.min(10000, Number(req.query.page) || 1));
    const perPage = Math.max(1, Math.min(100, Number(req.query.perPage) || 25));
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase().slice(0, 100) : '';
    const roleFilter = typeof req.query.role === 'string' ? req.query.role : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
    const authUsers = [];
    for (let currentPage = 1; currentPage <= 100; currentPage++) {
      const { data, error } = await context.admin.auth.admin.listUsers({ page: currentPage, perPage: 1000 });
      if (error) return respond(res, 502, { error: 'Users could not be loaded' });
      authUsers.push(...data.users);
      if (data.users.length < 1000) break;
    }
    const ids = authUsers.map((user) => user.id);
    const [profiles, assignments] = ids.length ? await Promise.all([
      context.admin.from('profiles').select('id, full_name, avatar_url, account_status').in('id', ids),
      context.admin.from('user_roles').select('user_id, roles(id, name, description)').in('user_id', ids)
    ]) : [{ data: [], error: null }, { data: [], error: null }];
    if (profiles.error || assignments.error) return respond(res, 502, { error: 'User data could not be loaded' });
    const profileMap = new Map(profiles.data.map((profile) => [profile.id, profile]));
    const roleMap = new Map();
    for (const assignment of assignments.data) roleMap.set(assignment.user_id, [...(roleMap.get(assignment.user_id) || []), assignment.roles]);
    const filtered = authUsers.map((user) => ({
      user_id: user.id,
      full_name: profileMap.get(user.id)?.full_name || user.user_metadata?.full_name || '',
      email: user.email,
      avatar_url: profileMap.get(user.id)?.avatar_url || null,
      roles: roleMap.get(user.id) || [],
      account_status: profileMap.get(user.id)?.account_status || (user.banned_until ? 'inactive' : 'pending'),
      email_confirmed_at: user.email_confirmed_at || null,
      created_at: user.created_at
    })).filter((user) => (!search || `${user.full_name} ${user.email}`.toLowerCase().includes(search))
      && (!roleFilter || user.roles.some((role) => role.name === roleFilter))
      && (!statusFilter || user.account_status === statusFilter));
    const start = (page - 1) * perPage;
    return respond(res, 200, { users: filtered.slice(start, start + perPage), page, perPage, total: filtered.length });
  }

  if (!method(req, res, 'POST')) return;
  const context = await authorize(req, res, 'users.create');
  if (!context) return;
  const invitationPermission = await context.admin.rpc('has_permission', {
    actor_id: context.user.id,
    required_permission: 'invitations.manage'
  });
  if (invitationPermission.error || !invitationPermission.data) return respond(res, 403, { error: 'Invitation management permission required' });
  const body = req.body || {};
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const roleId = Number(body.roleId);
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  if (fullName.length < 2 || fullName.length > 120 || !emailPattern.test(email) || email.length > 254 || !Number.isSafeInteger(roleId)) {
    return respond(res, 400, { error: 'Invalid name, email, or role' });
  }
  const { data: role, error: roleError } = await context.admin.from('roles').select('id, name').eq('id', roleId).single();
  if (roleError || !role) return respond(res, 400, { error: 'Role not found' });
  if (role.name === 'super_admin') return respond(res, 403, { error: 'Super admin assignment requires the dedicated secure bootstrap procedure' });
  for (let authPage = 1; authPage <= 100; authPage++) {
    const { data: existingAccounts, error: accountError } = await context.admin.auth.admin.listUsers({ page: authPage, perPage: 1000 });
    if (accountError) return respond(res, 502, { error: 'Existing accounts could not be checked' });
    if (existingAccounts.users.some((user) => user.email?.toLowerCase() === email)) return respond(res, 409, { error: 'An account with this email already exists; use the account management workflow' });
    if (existingAccounts.users.length < 1000) break;
  }
  const { data: existingInvitation, error: lookupError } = await context.admin.from('user_invitations').select('id, status').eq('email', email).maybeSingle();
  if (lookupError) return respond(res, 502, { error: 'Invitation status could not be checked' });
  let invitation;
  if (existingInvitation?.status === 'failed') {
    const { data, error } = await context.admin.from('user_invitations').update({
      invited_by: context.user.id, role_id: roleId, full_name: fullName, phone: phone || null, status: 'pending', auth_user_id: null, error_code: null, updated_at: new Date().toISOString()
    }).eq('id', existingInvitation.id).eq('status', 'failed').select('id').maybeSingle();
    if (error || !data) return respond(res, 409, { error: 'Invitation retry is already in progress' });
    invitation = data;
  } else if (existingInvitation) {
    return respond(res, 409, { error: `Invitation already exists with status ${existingInvitation.status}` });
  } else {
    const { data, error } = await context.admin.from('user_invitations').insert({
      email, invited_by: context.user.id, role_id: roleId, full_name: fullName, phone: phone || null, status: 'pending'
    }).select('id').single();
    if (error) return respond(res, 409, { error: 'Invitation already exists; refresh status before retrying' });
    invitation = data;
  }
  const { data: created, error: inviteError } = await context.admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName } });
  if (inviteError || !created.user) {
    await context.admin.from('user_invitations').update({ status: 'failed', error_code: 'auth_invite_failed' }).eq('id', invitation.id);
    return respond(res, 502, { error: 'Invitation could not be sent; its status is recorded as failed' });
  }
  const userId = created.user.id;
  const { error: linkError } = await context.admin.from('user_invitations').update({
    auth_user_id: userId, status: 'sent', updated_at: new Date().toISOString()
  }).eq('id', invitation.id).eq('status', 'pending');
  if (linkError) {
    await context.admin.auth.admin.deleteUser(userId);
    await context.admin.from('user_invitations').update({ status: 'failed', error_code: 'invitation_link_failed' }).eq('id', invitation.id);
    return respond(res, 502, { error: 'Invitation was sent but could not be linked; Auth account was removed' });
  }
  const { error: profileError } = await context.admin.from('profiles').upsert({
    id: userId, full_name: fullName, phone: phone || null, account_status: 'pending'
  });
  if (profileError) {
    await context.admin.auth.admin.deleteUser(userId);
    await context.admin.from('user_invitations').update({ status: 'failed', auth_user_id: null, error_code: 'profile_setup_failed' }).eq('id', invitation.id);
    return respond(res, 502, { error: 'Profile setup failed; Auth account was removed and invitation marked failed' });
  }
  const { error: logError } = await context.admin.from('activity_logs').insert({
    actor_id: context.user.id, action: 'user.invited', entity_type: 'user', entity_id: userId,
    details: { role: role.name, invitation_status: 'sent' }
  });
  if (logError) {
    await context.admin.auth.admin.deleteUser(userId);
    await context.admin.from('user_invitations').update({ status: 'failed', auth_user_id: null, error_code: 'audit_failed' }).eq('id', invitation.id);
    return respond(res, 502, { error: 'Audit failed; Auth account was removed and invitation marked failed' });
  }
  return respond(res, 201, { user: { id: userId, email, role: role.name, account_status: 'pending' }, invitation: { status: 'sent' } });
}
