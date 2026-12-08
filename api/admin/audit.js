import { authorize, respond } from '../_lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return respond(res, 405, { error: 'Method not allowed' });
  }
  const context = await authorize(req, res, 'audit.view');
  if (!context) return;
  const page = Math.max(1, Number(req.query.page) || 1);
  const { data, error } = await context.admin.from('activity_logs').select('id, actor_id, action, entity_type, entity_id, details, created_at').order('created_at', { ascending: false }).range((page - 1) * 50, page * 50 - 1);
  if (error) return respond(res, 502, { error: 'Audit log unavailable' });
  return respond(res, 200, { logs: data, page });
}
