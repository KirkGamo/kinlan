import { Stack } from 'expo-router';

import { FONT_FAMILY, useTheme } from '@/theme';

export const unstable_settings = { initialRouteName: 'welcome' };

/** Signed-out screens. Sign in and Sign up get a back arrow to Welcome; their large title is in the page. */
export default function AuthLayout() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{
        contentStyle: { backgroundColor: colors.bg },
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.text,
        headerTitleStyle: { fontFamily: FONT_FAMILY, fontWeight: '600' },
        headerShadowVisible: false,
      }}>
      <Stack.Screen name="welcome" options={{ headerShown: false }} />
      <Stack.Screen name="sign-in" options={{ title: 'Sign in', headerTitle: '' }} />
      <Stack.Screen name="sign-up" options={{ title: 'Create your account', headerTitle: '' }} />
    </Stack>
  );
}
