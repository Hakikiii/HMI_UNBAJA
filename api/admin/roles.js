import { audit, authorize, respond } from '../_lib/security.js';

async function requireSuperAdmin(context, res) {
  const { data, error } = await context.admin.from('user_roles').select('roles(name)').eq('user_id', context.user.id);
  if (error || !data.some((row) => row.roles?.name === 'super_admin')) {
    respond(res, 403, { error: 'Only Super Admin can manage roles and permissions' });
    return false;
  }
  return true;
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const context = await authorize(req, res, 'roles.view');
    if (!context) return;
    const [roles, permissions, assignments] = await Promise.all([
      context.admin.from('roles').select('id, name, description, is_system').order('name'),
      context.admin.from('permissions').select('id, code, description').order('code'),
      context.admin.from('role_permissions').select('role_id, permission_id')
    ]);
    if (roles.error || permissions.error || assignments.error) return respond(res, 502, { error: 'Roles could not be loaded' });
    const permissionMap = new Map();
    for (const row of assignments.data) permissionMap.set(row.role_id, [...(permissionMap.get(row.role_id) || []), row.permission_id]);
    const userCounts = new Map();
    const { data: userAssignments, error: userAssignmentError } = await context.admin.from('user_roles').select('role_id');
    if (userAssignmentError) return respond(res, 502, { error: 'Role user counts could not be loaded' });
    for (const row of userAssignments) userCounts.set(row.role_id, (userCounts.get(row.role_id) || 0) + 1);
    return respond(res, 200, {
      roles: roles.data.map((role) => ({ ...role, permissionIds: permissionMap.get(role.id) || [], userCount: userCounts.get(role.id) || 0 })),
      permissions: permissions.data
    });
  }

  if (req.method === 'POST') {
    const context = await authorize(req, res, 'roles.create');
    if (!context || !await requireSuperAdmin(context, res)) return;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().toLowerCase().replace(/\s+/g, '_') : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    if (!/^[a-z][a-z0-9_]{1,49}$/.test(name) || description.length > 500) return respond(res, 400, { error: 'Invalid role name or description' });
    const { data, error } = await context.admin.from('roles').insert({ name, description, is_system: false }).select('id, name, description').single();
    if (error) return respond(res, 400, { error: 'Role could not be created' });
    await audit(context.admin, context.user.id, 'role.created', 'role', data.id, { name });
    return respond(res, 201, { role: data });
  }

  if (req.method === 'PATCH') {
    const context = await authorize(req, res, 'roles.update');
    if (!context || !await requireSuperAdmin(context, res)) return;
    const id = Number(req.body?.id);
    if (req.body?.name !== undefined || req.body?.description !== undefined) {
      if (!Number.isSafeInteger(id) || id < 1) return respond(res, 400, { error: 'Invalid role ID' });
      const { data: existing, error: existingError } = await context.admin.from('roles').select('id, name, is_system').eq('id', id).single();
      if (existingError || !existing) return respond(res, 404, { error: 'Role not found' });
      if (existing.name === 'super_admin') return respond(res, 403, { error: 'The Super Admin role is immutable' });
      const updates = {};
      if (req.body.name !== undefined) {
        const name = typeof req.body.name === 'string' ? req.body.name.trim().toLowerCase().replace(/\s+/g, '_') : '';
        if (!/^[a-z][a-z0-9_]{1,49}$/.test(name)) return respond(res, 400, { error: 'Invalid role name' });
        updates.name = name;
      }
      if (req.body.description !== undefined) {
        if (typeof req.body.description !== 'string' || req.body.description.length > 500) return respond(res, 400, { error: 'Invalid role description' });
        updates.description = req.body.description.trim();
      }
      const { error } = await context.admin.from('roles').update(updates).eq('id', id);
      if (error) return respond(res, 400, { error: 'Role could not be updated' });
      await audit(context.admin, context.user.id, 'role.updated', 'role', id, updates);
      return respond(res, 200, { success: true });
    }
    if (req.body?.permissionCode !== undefined) {
      const code = typeof req.body.permissionCode === 'string' ? req.body.permissionCode.trim() : '';
      const description = typeof req.body.permissionDescription === 'string' ? req.body.permissionDescription.trim() : '';
      if (!/^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$/.test(code) || description.length > 500) return respond(res, 400, { error: 'Invalid permission' });
      const permissionContext = await authorize(req, res, 'permissions.create');
      if (!permissionContext) return;
      const { data, error } = await context.admin.from('permissions').insert({ code, description }).select('id, code, description').single();
      if (error) return respond(res, 400, { error: 'Permission could not be created' });
      await audit(context.admin, context.user.id, 'permission.created', 'permission', data.id, { code });
      return respond(res, 201, { permission: data });
    }
    const permissionIds = req.body?.permissionIds;
    if (!Number.isSafeInteger(id) || id < 1 || !Array.isArray(permissionIds) || permissionIds.length > 200 || permissionIds.some((value) => !Number.isSafeInteger(value) || value < 1)) return respond(res, 400, { error: 'Invalid role permissions' });
    const { data: role, error: roleError } = await context.admin.from('roles').select('id, name, is_system').eq('id', id).single();
    if (roleError || !role) return respond(res, 404, { error: 'Role not found' });
    if (role.name === 'super_admin' && permissionIds.length === 0) return respond(res, 400, { error: 'Super Admin must retain permissions' });
    const { data: permissions, error: permissionError } = await context.admin.from('permissions').select('id').in('id', permissionIds);
    if (permissionError || permissions.length !== new Set(permissionIds).size) return respond(res, 400, { error: 'Unknown permissions supplied' });
    const { error: replaceError } = await context.admin.rpc('replace_role_permissions', {
      actor_user_id: context.user.id,
      target_role_id: id,
      permission_ids: permissionIds
    });
    if (replaceError) return respond(res, 502, { error: 'Role permissions could not be updated' });
    return respond(res, 200, { success: true });
  }

  if (req.method === 'DELETE') {
    const context = await authorize(req, res, 'roles.delete');
    if (!context || !await requireSuperAdmin(context, res)) return;
    const id = Number(req.query.id);
    if (!Number.isSafeInteger(id) || id < 1) return respond(res, 400, { error: 'Invalid role ID' });
    const { data: role, error } = await context.admin.from('roles').select('id, name, is_system').eq('id', id).single();
    if (error || !role) return respond(res, 404, { error: 'Role not found' });
    if (role.is_system || role.name === 'super_admin') return respond(res, 403, { error: 'System roles cannot be deleted' });
    const { count, error: countError } = await context.admin.from('user_roles').select('*', { count: 'exact', head: true }).eq('role_id', id);
    if (countError || count) return respond(res, 409, { error: 'Remove this role from all users before deleting it' });
    const { error: deleteError } = await context.admin.from('roles').delete().eq('id', id);
    if (deleteError) return respond(res, 502, { error: 'Role could not be deleted' });
    await audit(context.admin, context.user.id, 'role.deleted', 'role', id, { name: role.name });
    return respond(res, 200, { success: true });
  }

  res.setHeader('Allow', 'GET, POST, PATCH, DELETE');
  return respond(res, 405, { error: 'Method not allowed' });
}
