import { escapeHtml } from '@/features/newsletters/template';

export interface PairingEmailInput {
  recipientName: string;
  role: 'MENTOR' | 'MENTEE';
  partners: Array<{ name: string; email: string }>;
  accessUrl: string;
  portalUrl: string;
  expiresInDays: number;
}

/** Based on the supplied HTML sample; tables and inline styles also work in Outlook. */
export function renderPairingEmail(input: PairingEmailInput) {
  const portal = new URL(input.portalUrl);
  const access = new URL(input.accessUrl);
  if (!['https:', 'http:'].includes(portal.protocol) || access.origin !== portal.origin) {
    throw new Error('The access link must belong to the mentorship portal.');
  }
  const role = input.role === 'MENTOR' ? 'Mentor' : 'Mentee';
  const subject = 'Your Phase Two Dangote Mentorship pairing and portal access';
  const intro =
    'We are pleased to inform you that the matching process for Phase Two of the Dangote Group Mentorship Programme has been completed successfully.';
  const instructions = `Use your personal access link below to set your password and access the platform. The link is single-use and expires in ${input.expiresInDays} days. After setting your password, you will be signed in. For future visits, sign in with your registered email address and password.`;
  const text = `Dear ${input.recipientName},\n\n${intro}\n\nYour Role: ${role}\n\n${input.partners.map((p) => `Assigned ${role === 'Mentor' ? 'Mentee' : 'Mentor'}: ${p.name}\nPartner's Email: ${p.email}`).join('\n\n')}\n\n${instructions}\n\nAccess Portal: ${access.href}\n\nPlease keep this link private. If it expires, contact the programme administrator for a new invitation.\n\nPlease log in promptly and connect with your assigned partner${input.partners.length > 1 ? 's' : ''} to begin your mentorship journey.\n\nBest regards,\nThe Mentorship Team\nKennedia Consulting`;
  const e = escapeHtml;
  const details = input.partners
    .map(
      (p) =>
        `<p style="margin:8px 0"><strong>Assigned ${role === 'Mentor' ? 'Mentee' : 'Mentor'}:</strong> ${e(p.name)}<br><strong>Partner's Email:</strong> <a href="mailto:${e(p.email)}" style="color:#0B7A12">${e(p.email)}</a></p>`,
    )
    .join('');
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mentorship Pairing Confirmation</title></head><body style="margin:0;padding:20px;background:#f4f6f8;font-family:Arial,sans-serif;color:#333"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#fff;border-radius:8px;overflow:hidden"><tr><td align="center" style="background:#0B7A12;color:#fff;padding:22px"><img src="${e(new URL('/brand/dangote-logo.png', portal).href)}" alt="Dangote Group Logo" width="90" style="display:block;width:90px;height:auto;margin:0 auto 10px"><h1 style="margin:10px 0 0;font-size:20px">Mentorship Pairing Confirmation</h1></td></tr><tr><td style="padding:25px;line-height:1.6;font-size:14px"><p>Dear <strong>${e(input.recipientName)}</strong>,</p><p>${e(intro)}</p><p>Your assigned pairing details are below:</p><table role="presentation" width="100%" cellspacing="0" cellpadding="15" style="background:#f4f8f4;border-radius:6px"><tr><td><p style="margin:8px 0"><strong>Your Role:</strong> ${role}</p>${details}</td></tr></table><p><strong>Access Your Mentorship Portal</strong></p><p>${e(instructions)}</p><p style="text-align:center;padding:10px"><a href="${e(access.href)}" style="display:inline-block;background:#0B7A12;color:#fff;text-decoration:none;padding:12px 22px;border-radius:5px;font-weight:bold">Access Portal</a></p><p>If the button does not work, copy this link into your browser:<br><a href="${e(access.href)}" style="color:#0B7A12;word-break:break-all">${e(access.href)}</a></p><p>Please keep this link private. If it expires, contact the programme administrator for a new invitation.</p><p>Please log in promptly and connect with your assigned partner${input.partners.length > 1 ? 's' : ''} to begin your mentorship journey.</p><p>We wish you a productive and rewarding experience.</p><p>Best regards,<br><strong>The Mentorship Team</strong><br>Kennedia Consulting</p></td></tr><tr><td align="center" style="background:#f4f6f8;padding:15px;font-size:12px;color:#777">Dangote Group Mentorship Programme</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}
