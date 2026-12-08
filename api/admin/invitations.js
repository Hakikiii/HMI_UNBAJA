import { authorize, respond } from '../_lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return respond(res, 405, { error: 'Method not allowed' });
  }
  const context = await authorize(req, res, 'invitations.view');
  if (!context) return;

  const page = Math.max(1, Math.min(10000, Number(req.query.page) || 1));
  const perPage = Math.max(1, Math.min(100, Number(req.query.perPage) || 25));
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase().slice(0, 100) : '';
  const status = typeof req.query.status === 'string' && ['pending', 'sent', 'accepted', 'failed'].includes(req.query.status) ? req.query.status : '';
  const safeSearch = search.replace(/[,%()\\]/g, '');
  const confirmationMap = new Map();
  for (let authPage = 1; authPage <= 100; authPage++) {
    const { data: authUsers, error: authError } = await context.admin.auth.admin.listUsers({ page: authPage, perPage: 1000 });
    if (authError) return respond(res, 502, { error: 'Invitation confirmation state could not be loaded' });
    for (const user of authUsers.users) confirmationMap.set(user.id, user.email_confirmed_at || null);
    if (authUsers.users.length < 1000) break;
  }
  let query = context.admin.from('user_invitations')
    .select('id, email, full_name, role_id, status, created_at, updated_at, accepted_at, auth_user_id, error_code, roles(id, name)')
    .order('created_at', { ascending: false });
  if (status === 'accepted') query = query.in('status', ['sent', 'accepted']);
  else if (status) query = query.eq('status', status);
  if (safeSearch) query = query.or(`email.ilike.%${safeSearch}%,full_name.ilike.%${safeSearch}%`);
  const { data, error } = await query.range(0, 9999);
  if (error) return respond(res, 502, { error: 'Invitations could not be loaded' });

  let invitations = data.map((invitation) => {
    const confirmedAt = invitation.auth_user_id ? confirmationMap.get(invitation.auth_user_id) || null : null;
    return {
      id: invitation.id,
      email: invitation.email,
      full_name: invitation.full_name,
      role: invitation.roles,
      status: confirmedAt ? 'accepted' : invitation.status,
      created_at: invitation.created_at,
      updated_at: invitation.updated_at,
      accepted_at: invitation.accepted_at || confirmedAt,
      user_id: invitation.auth_user_id,
      email_confirmed_at: confirmedAt,
      error_code: invitation.status === 'failed' ? invitation.error_code : null
    };
  });
  if (status === 'accepted') invitations = invitations.filter((item) => item.status === 'accepted');
  const start = (page - 1) * perPage;
  return respond(res, 200, { invitations: invitations.slice(start, start + perPage), page, perPage, total: invitations.length });
}
