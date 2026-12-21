import { AuthShell, ForgotPasswordForm } from '@/components/auth/AuthForms';

export const metadata = { title: 'Reset password · Quantum AI Trading Terminal' };

export default function ForgotPasswordPage() {
  return (
    <AuthShell title="Reset password" subtitle="We will issue a single-use reset token valid for 30 minutes.">
      <ForgotPasswordForm />
    </AuthShell>
  );
}
