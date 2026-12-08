import { authorize, respond, validUuid } from '../../_lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return respond(res, 405, { error: 'Method not allowed' });
  }
  const context = await authorize(req, res, 'users.view');
  if (!context) return;
  const id = req.query.id;
  if (!validUuid(id)) return respond(res, 400, { error: 'Invalid user ID' });
  const [{ data: authResult, error: authError }, profileResult, roleResult, invitationResult] = await Promise.all([
    context.admin.auth.admin.getUserById(id),
    context.admin.from('profiles').select('id, full_name, phone, avatar_url, account_status, created_at').eq('id', id).maybeSingle(),
    context.admin.from('user_roles').select('roles(id, name, description)').eq('user_id', id),
    context.admin.from('user_invitations').select('status, accepted_at').eq('auth_user_id', id).maybeSingle()
  ]);
  if (authError || !authResult.user) return respond(res, 404, { error: 'User not found' });
  if (profileResult.error || roleResult.error || invitationResult.error) return respond(res, 502, { error: 'User details could not be loaded' });
  const user = authResult.user;
  const invitation = invitationResult.data;
  return respond(res, 200, {
    user_id: user.id,
    full_name: profileResult.data?.full_name || user.user_metadata?.full_name || '',
    email: user.email,
    avatar_url: profileResult.data?.avatar_url || null,
    roles: roleResult.data.map((row) => row.roles),
    account_status: profileResult.data?.account_status || (user.banned_until ? 'inactive' : 'pending'),
    invitation_status: user.email_confirmed_at && invitation ? 'accepted' : invitation?.status || null,
    email_confirmed_at: user.email_confirmed_at || null,
    created_at: user.created_at,
    accepted_at: user.email_confirmed_at ? invitation?.accepted_at || user.email_confirmed_at : null
  });
}
