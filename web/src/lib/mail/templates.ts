import { sendMail } from './outbox';

const APP_URL = () => process.env.APP_URL?.replace(/\/$/, '') ?? 'http://localhost:3000';

export async function sendVerificationEmail(to: string, token: string) {
  const link = `${APP_URL()}/verify-email?token=${encodeURIComponent(token)}`;
  return sendMail(to, 'Verify your QUANTUM AI account', `Confirm your email address: ${link}\n\nThis link expires in 24 hours.`);
}

export async function sendPasswordResetEmail(to: string, token: string) {
  const link = `${APP_URL()}/reset-password?token=${encodeURIComponent(token)}`;
  return sendMail(to, 'Reset your QUANTUM AI password', `Reset your password: ${link}\n\nThis link expires in 30 minutes. If you did not request it, ignore this email.`);
}
