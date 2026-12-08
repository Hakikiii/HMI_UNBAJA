import { audit, authorize, respond, validUuid } from '../_lib/security.js';

export default async function handler(req, res) {
  if (req.method === 'PATCH') {
    const context = await authorize(req, res, 'users.update');
    if (!context) return;
    const { userId, fullName, phone, accountStatus, roleIds } = req.body || {};
    if (!validUuid(userId)) return respond(res, 400, { error: 'Invalid user ID' });
    if (fullName !== undefined && (typeof fullName !== 'string' || fullName.trim().length < 2 || fullName.trim().length > 120)) return respond(res, 400, { error: 'Invalid name' });
    if (phone !== undefined && (typeof phone !== 'string' || phone.length > 30)) return respond(res, 400, { error: 'Invalid phone number' });
    if (accountStatus !== undefined && !['active', 'inactive', 'pending'].includes(accountStatus)) return respond(res, 400, { error: 'Invalid account status' });
    if (roleIds !== undefined && (!Array.isArray(roleIds) || roleIds.length > 10 || roleIds.some((id) => !Number.isSafeInteger(id)))) return respond(res, 400, { error: 'Invalid role assignments' });

    const { data: targetRoles, error: targetRoleError } = await context.admin.from('user_roles').select('role_id, roles(name)').eq('user_id', userId);
    if (targetRoleError) return respond(res, 502, { error: 'User roles could not be loaded' });
    const targetIsSuper = targetRoles.some((item) => item.roles?.name === 'super_admin');
    if (targetIsSuper && (accountStatus === 'inactive' || accountStatus === 'pending')) return respond(res, 403, { error: 'Change Super Admin access through the dedicated security page' });
    if (roleIds?.length) {
      const { data: roles, error } = await context.admin.from('roles').select('id, name').in('id', roleIds);
      if (error || roles.length !== new Set(roleIds).size) return respond(res, 400, { error: 'Unknown roles supplied' });
      if (roles.some((role) => role.name === 'super_admin')) return respond(res, 403, { error: 'Super Admin role changes require the protected bootstrap procedure' });
    }

    const updates = {};
    if (fullName !== undefined) updates.full_name = fullName.trim();
    if (phone !== undefined) updates.phone = phone.trim() || null;
    if (accountStatus !== undefined) updates.account_status = accountStatus;
    const { error: profileError } = Object.keys(updates).length
      ? await context.admin.from('profiles').update(updates).eq('id', userId)
      : { error: null };
    if (profileError) return respond(res, 502, { error: 'Profile could not be updated' });

    if (accountStatus) {
      const banDuration = accountStatus === 'active' ? 'none' : '876000h';
      const { error } = await context.admin.auth.admin.updateUserById(userId, { ban_duration: banDuration });
      if (error) return respond(res, 502, { error: 'Auth account status could not be updated' });
    }
    if (roleIds) {
      const { error } = await context.admin.rpc('replace_user_roles', { actor_user_id: context.user.id, target_user_id: userId, role_ids: roleIds });
      if (error) return respond(res, 502, { error: 'Roles could not be updated' });
    }
    await audit(context.admin, context.user.id, 'user.updated', 'user', userId, { fields: Object.keys(req.body || {}) });
    return respond(res, 200, { success: true });
  }

  if (req.method === 'DELETE') {
    const context = await authorize(req, res, 'users.delete');
    if (!context) return;
    const userId = req.query.id;
    if (!validUuid(userId)) return respond(res, 400, { error: 'Invalid user ID' });
    const { data: roles, error: roleError } = await context.admin.from('user_roles').select('roles(name)').eq('user_id', userId);
    if (roleError) return respond(res, 502, { error: 'User roles could not be loaded' });
    if (roles.some((item) => item.roles?.name === 'super_admin')) return respond(res, 403, { error: 'Revoke Super Admin access through the dedicated security page before deleting the user' });
    await audit(context.admin, context.user.id, 'user.deleted', 'user', userId);
    const { error } = await context.admin.auth.admin.deleteUser(userId);
    if (error) return respond(res, 502, { error: 'User could not be deleted' });
    return respond(res, 200, { success: true });
  }
  res.setHeader('Allow', 'PATCH, DELETE');
  return respond(res, 405, { error: 'Method not allowed' });
}
