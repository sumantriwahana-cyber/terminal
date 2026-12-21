import { AuthShell, LoginForm } from '@/components/auth/AuthForms';

export const metadata = { title: 'Sign in · Quantum AI Trading Terminal' };

export default function LoginPage() {
  return (
    <AuthShell title="Sign in" subtitle="Access your terminal, watchlists and saved layouts.">
      <LoginForm />
    </AuthShell>
  );
}
