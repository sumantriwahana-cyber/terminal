import { AuthShell, RegisterForm } from '@/components/auth/AuthForms';

export const metadata = { title: 'Create account · Quantum AI Trading Terminal' };

export default function RegisterPage() {
  return (
    <AuthShell title="Create account" subtitle="Free plan, no card required. Upgrade only after a verified payment.">
      <RegisterForm />
    </AuthShell>
  );
}
