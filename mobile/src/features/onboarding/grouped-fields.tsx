import { Link, type Href } from 'expo-router';
import { type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { Mark, Text, Wordmark } from '@/components/ui';
import { makeStyles, space, touch } from '@/theme';

/** The centred brand block over a sign-in form: the arc mark, the wordmark, the large title. */
export function AuthHeader({ title, children }: { title: string; children?: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.brand}>
      <Mark width={72} />
      <Wordmark size={28} />
      <Text role="largeTitle" align="center" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** The plain secondary link under a form ("New to KinLAN? Create an account"), 44 pt tall. */
export function SwitchLink({ prompt, label, href }: { prompt: string; label: string; href: Href }) {
  const styles = useStyles();
  return (
    <Link href={href} replace asChild>
      <Pressable accessibilityRole="link" accessibilityLabel={`${prompt} ${label}`} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
        <Text role="subheadline" color="text2" align="center">
          {`${prompt} `}
          <Text role="subheadline" color="tint" strong>
            {label}
          </Text>
        </Text>
      </Pressable>
    </Link>
  );
}

const useStyles = makeStyles(() => ({
  link: { minHeight: touch.min, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  brand: { alignItems: 'center', gap: space.s3, paddingTop: space.s4 },
}));
