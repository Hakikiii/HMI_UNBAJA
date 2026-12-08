import { createClient } from '@supabase/supabase-js';

export function clients() {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anonKey || !serviceKey) throw new Error('Server Supabase environment is incomplete');
  return {
    auth: createClient(url, anonKey, { auth: { persistSession: false } }),
    admin: createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  };
}

export function respond(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(status).json(body);
}

export function method(req, res, expected) {
  if (req.method === expected) return true;
  res.setHeader('Allow', expected);
  respond(res, 405, { error: 'Method not allowed' });
  return false;
}

export async function authorize(req, res, permission) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    respond(res, 401, { error: 'Authentication required' });
    return null;
  }
  let supabase;
  try {
    supabase = clients();
  } catch {
    respond(res, 503, { error: 'Server configuration unavailable' });
    return null;
  }
  const { data, error } = await supabase.auth.auth.getUser(token);
  if (error || !data.user) {
    respond(res, 401, { error: 'Invalid session' });
    return null;
  }
  const { data: allowed, error: permissionError } = await supabase.admin.rpc('has_permission', {
    actor_id: data.user.id,
    required_permission: permission
  });
  if (permissionError || !allowed) {
    respond(res, 403, { error: 'Insufficient permission' });
    return null;
  }
  return { user: data.user, ...supabase };
}

export async function isSuperAdmin(admin, userId) {
  const { data, error } = await admin.from('user_roles').select('roles(name)').eq('user_id', userId);
  return !error && data.some((row) => row.roles?.name === 'super_admin');
}

export async function audit(admin, actorId, action, entityType, entityId, details = {}) {
  const { error } = await admin.from('activity_logs').insert({
    actor_id: actorId,
    action,
    entity_type: entityType,
    entity_id: entityId,
    details
  });
  if (error) throw error;
}

export function validUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
