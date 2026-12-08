import { audit, authorize, respond, validUuid } from '../_lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'POST' && req.method !== 'DELETE') {
    res.setHeader('Allow', 'POST, DELETE');
    return respond(res, 405, { error: 'Method not allowed' });
  }
  const context = await authorize(req, res, 'invitations.manage');
  if (!context) return;
  const id = req.method === 'DELETE' ? req.query.id : req.body?.id;
  if (!validUuid(id)) return respond(res, 400, { error: 'Invalid invitation ID' });
  const { data: invitation, error } = await context.admin.from('user_invitations')
    .select('id, email, full_name, phone, status, auth_user_id').eq('id', id).single();
  if (error || !invitation) return respond(res, 404, { error: 'Invitation not found' });
  if (invitation.status === 'accepted' || invitation.auth_user_id) return respond(res, 409, { error: 'Accepted invitations are linked to an Auth account and cannot be removed or resent here' });
  if (req.method === 'POST') {
    if (!['pending', 'sent', 'failed'].includes(invitation.status)) return respond(res, 409, { error: 'Invitation cannot be retried in its current state' });
    for (let authPage = 1; authPage <= 100; authPage++) {
      const { data: users, error: usersError } = await context.admin.auth.admin.listUsers({ page: authPage, perPage: 1000 });
      if (usersError) return respond(res, 502, { error: 'Existing Auth accounts could not be checked' });
      if (users.users.some((user) => user.email?.toLowerCase() === invitation.email.toLowerCase())) return respond(res, 409, { error: 'An Auth account already exists for this email; it will not be duplicated' });
      if (users.users.length < 1000) break;
    }
    const { data: created, error: inviteError } = await context.admin.auth.admin.inviteUserByEmail(invitation.email);
    if (inviteError || !created.user) {
      await context.admin.from('user_invitations').update({ status: 'failed', error_code: 'resend_failed', updated_at: new Date().toISOString() }).eq('id', id);
      await audit(context.admin, context.user.id, 'invitation.resend_failed', 'invitation', id);
      return respond(res, 502, { error: 'Invitation resend failed' });
    }
    const { error: updateError } = await context.admin.from('user_invitations').update({
      status: 'sent', auth_user_id: created.user.id, error_code: null, updated_at: new Date().toISOString()
    }).eq('id', id);
    if (updateError) {
      await context.admin.auth.admin.deleteUser(created.user.id);
      return respond(res, 502, { error: 'Invitation status update failed; Auth user was removed' });
    }
    const { error: profileError } = await context.admin.from('profiles').upsert({
      id: created.user.id, full_name: invitation.full_name, phone: invitation.phone, account_status: 'pending'
    });
    if (profileError) {
      await context.admin.auth.admin.deleteUser(created.user.id);
      await context.admin.from('user_invitations').update({ status: 'failed', auth_user_id: null, error_code: 'profile_setup_failed' }).eq('id', id);
      return respond(res, 502, { error: 'Invitation profile setup failed' });
    }
    await audit(context.admin, context.user.id, 'invitation.resent', 'invitation', id);
    return respond(res, 200, { status: 'sent' });
  }
  const { error: deleteError } = await context.admin.from('user_invitations').delete().eq('id', id);
  if (deleteError) return respond(res, 502, { error: 'Invitation could not be cancelled' });
  await audit(context.admin, context.user.id, 'invitation.cancelled', 'invitation', id, { email: invitation.email });
  return respond(res, 200, { success: true });
}
