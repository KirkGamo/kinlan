import { useState } from 'react';

import { ApiError } from '@/api/client';
import { useSession } from '@/api/session';
import { Button, Field, FieldGroup, FormScreen, Text } from '@/components/ui';
import { SlowHint } from '@/components/ui/brand';
import { AuthHeader, SwitchLink } from '@/features/onboarding/grouped-fields';

export default function SignInScreen() {
  const { signIn } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!email.includes('@') || !password) {
      setError('Enter your email and password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password); // on success the navigator switches to the app
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  }

  return (
    <FormScreen>
      <AuthHeader title="Sign in">
        <Text role="body" color="text2" align="center">
          Welcome back. Sign in to see your Circle’s networks.
        </Text>
      </AuthHeader>
      <FieldGroup>
        <Field
          label="Email"
          placeholder="name@example.com"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="next"
        />
        <Field
          label="Password"
          placeholder="Your password"
          value={password}
          onChangeText={setPassword}
          secret
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
      </FieldGroup>
      {error ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <Button label="Sign in" onPress={submit} loading={busy} />
      <SlowHint active={busy} />
      <SwitchLink prompt="New to KinLAN?" label="Create an account" href="/sign-up" />
    </FormScreen>
  );
}
