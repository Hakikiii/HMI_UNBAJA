import { audit, authorize, respond, validUuid } from '../_lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return respond(res, 405, { error: 'Method not allowed' });
  }
  const context = await authorize(req, res, 'invitations.manage');
  if (!context) return;
  const userId = req.body?.userId;
  if (!validUuid(userId)) return respond(res, 400, { error: 'Invalid user ID' });
  const { data: authResult, error: authError } = await context.admin.auth.admin.getUserById(userId);
  if (authError || !authResult.user) return respond(res, 404, { error: 'Auth user not found' });
  if (!authResult.user.email_confirmed_at) return respond(res, 409, { error: 'Email has not been confirmed' });
  const { data: invitation, error } = await context.admin.from('user_invitations').select('id').eq('auth_user_id', userId).single();
  if (error || !invitation) return respond(res, 404, { error: 'Invitation not found' });
  const { error: completionError } = await context.admin.rpc('complete_user_invitation', {
    actor_user_id: context.user.id,
    target_user_id: userId
  });
  if (completionError) return respond(res, 502, { error: 'Invitation reconciliation failed' });
  try {
    await audit(context.admin, context.user.id, 'invitation.reconciled', 'user', userId, { email_confirmed_at: authResult.user.email_confirmed_at });
  } catch {
    return respond(res, 502, { error: 'Invitation was synchronized but audit logging failed' });
  }
  return respond(res, 200, { status: 'accepted', accepted_at: authResult.user.email_confirmed_at });
}
