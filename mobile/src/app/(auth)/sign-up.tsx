import { useState } from 'react';

import { ApiError } from '@/api/client';
import { useSession } from '@/api/session';
import { Button, Field, FieldGroup, FormScreen, Text } from '@/components/ui';
import { SlowHint } from '@/components/ui/brand';
import { AuthHeader, SwitchLink } from '@/features/onboarding/grouped-fields';

type Errors = { name?: string; email?: string; password?: string; form?: string };

export default function SignUpScreen() {
  const { signUp } = useSession();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Errors>({});

  async function submit() {
    const found: Errors = {};
    if (!name.trim()) found.name = 'Enter the name your Circle will see.';
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) found.email = 'Enter an email address like ana@example.com.';
    if (password.length < 8) found.password = 'Use at least 8 characters.';
    setErrors(found);
    if (Object.keys(found).length) return;

    setBusy(true);
    try {
      await signUp(name, email, password); // on success the navigator switches to the app
    } catch (e) {
      if (e instanceof ApiError && e.code === 'email_taken') {
        setErrors({ email: 'That email already has an account. Sign in instead.' });
      } else if (e instanceof ApiError && e.code === 'validation_error' && e.message.startsWith('email')) {
        // The server's validator is stricter than ours (for example reserved domains).
        setErrors({ email: 'That email address doesn’t look right. Check it and try again.' });
      } else {
        setErrors({ form: e instanceof ApiError ? e.message : 'Something went wrong. Try again.' });
      }
      setBusy(false);
    }
  }

  return (
    <FormScreen>
      <AuthHeader title="Create your account">
        <Text role="body" color="text2" align="center">
          You’ll create or join a Circle next: the people who look after a network together.
        </Text>
      </AuthHeader>
      <FieldGroup>
        <Field
          label="Your name"
          placeholder="First and last name"
          value={name}
          onChangeText={setName}
          error={errors.name}
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
          returnKeyType="next"
        />
        <Field
          label="Email"
          placeholder="name@example.com"
          value={email}
          onChangeText={setEmail}
          error={errors.email}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="next"
        />
        <Field
          label="Password"
          placeholder="At least 8 characters"
          value={password}
          onChangeText={setPassword}
          error={errors.password}
          hint="At least 8 characters."
          secret
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
      </FieldGroup>
      {errors.form ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {errors.form}
        </Text>
      ) : null}
      <Button label="Create account" onPress={submit} loading={busy} />
      <SlowHint active={busy} />
      <SwitchLink prompt="Already have an account?" label="Sign in" href="/sign-in" />
    </FormScreen>
  );
}
