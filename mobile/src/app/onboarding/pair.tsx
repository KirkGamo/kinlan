import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { usePairingCode, useSite, useSiteSummary } from '@/api/circles';
import { Button, Card, ErrorCard, FormScreen, Loader, SectionLabel, StatusChip, Text } from '@/components/ui';
import { useAfter } from '@/components/ui/brand';
import { haptics } from '@/haptics';
import { AGENT_PAGE, AGENT_URL } from '@/links';
import { radius, space, makeStyles } from '@/theme';

/**
 * Pair the agent (briefs.md section 4): a 6-digit code with a 10-minute countdown and a copy
 * button, the PC steps with the consent wording, and a live wait that turns into "Connected".
 */
export default function PairScreen() {
  const { site: siteId } = useLocalSearchParams<{ site: string }>();
  const site = useSite(siteId, true); // polls every 3 s until the agent connects
  const connected = !!site.data && site.data.status !== 'pending';
  const summary = useSiteSummary(siteId, connected);

  // Confirm once when the agent connects while the user waits here (not on a revisit).
  const waited = useRef(false);
  useEffect(() => {
    if (!site.data) return;
    if (!connected) waited.current = true;
    else if (waited.current) {
      waited.current = false;
      haptics.confirm();
    }
  }, [connected, site.data]);

  if (site.isPending) {
    return (
      <FormScreen>
        <Loader label="Loading the site" slowHint />
      </FormScreen>
    );
  }
  if (site.isError) {
    return (
      <FormScreen>
        <ErrorCard message={site.error.message} onRetry={() => void site.refetch()} />
      </FormScreen>
    );
  }
  if (connected) return <Connected siteName={site.data.name} devices={summary.data?.devices_total} />;
  return <Waiting siteId={siteId} siteName={site.data.name} />;
}

/** Shown while the site waits for its agent; mounting it asks the server for a fresh code. */
function Waiting({ siteId, siteName }: { siteId: string; siteName: string }) {
  const styles = useStyles();
  const pairing = usePairingCode(siteId);
  const { mutate: newCode } = pairing;
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);

  useEffect(() => newCode(), [newCode]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  const code = pairing.data?.code;
  const secondsLeft = pairing.data
    ? Math.max(0, Math.round((Date.parse(pairing.data.expires_at) - now) / 1000))
    : 0;
  const expired = !!pairing.data && secondsLeft === 0;
  const longWait = useAfter(LONG_WAIT_MS, !!code && !expired);

  async function copy() {
    if (!code) return;
    await Clipboard.setStringAsync(code);
    haptics.confirm();
    setCopied(true);
    setTimeout(() => setCopied(false), 2_000);
  }

  const [linkCopied, setLinkCopied] = useState(false);
  async function copyLink() {
    await Clipboard.setStringAsync(AGENT_URL);
    haptics.confirm();
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2_000);
  }

  return (
    <FormScreen>
      <Card style={styles.codeCard}>
        <Text role="bodySmall" color="text2" align="center">
          {`Pairing code for ${siteName}`}
        </Text>
        {pairing.isError ? (
          <View style={styles.codeError}>
            <StatusChip tone="down" label="No code yet" />
            <Text role="bodySmall" color="text2" align="center" accessibilityRole="alert">
              {pairing.error.message}
            </Text>
            <Button label="Try again" variant="ghost" onPress={() => newCode()} />
          </View>
        ) : !code ? (
          <Loader label="Making a pairing code" slowHint />
        ) : (
          <View
            style={styles.digits}
            accessible
            accessibilityLabel={`Pairing code ${code.split('').join(' ')}${expired ? ', expired' : ''}`}>
            {code.split('').map((digit, i) => (
              <View key={i} style={[styles.digit, i === 3 && styles.gap, expired && styles.expired]}>
                <Text role="display">{digit}</Text>
              </View>
            ))}
          </View>
        )}
        {code && !expired ? (
          <Text role="bodySmall" color="text2" align="center">
            Expires in{' '}
            <Text role="bodySmall" color="yellow">
              {`${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`}
            </Text>
          </Text>
        ) : null}
        {expired ? (
          <Button label="This code expired. Get a new one" onPress={() => newCode()} loading={pairing.isPending} />
        ) : (
          <Button label={copied ? 'Copied' : 'Copy code'} variant="ghost" onPress={copy} disabled={!code} />
        )}
      </Card>

      <Card style={styles.waiting}>
        {expired ? (
          <StatusChip tone="down" label="Expired" />
        ) : (
          <Loader label="Waiting for the agent" />
        )}
        <View style={styles.waitingText}>
          <Text role="title" accessibilityLiveRegion="polite">
            {expired ? 'Code expired: get a new one above' : 'Waiting for the agent…'}
          </Text>
          <Text role="bodySmall" color="text2">
            {expired
              ? 'The agent can’t use an old code. Get a new one, then type it on the PC.'
              : 'Keep this screen open. It changes as soon as the PC connects.'}
          </Text>
          {longWait ? (
            <Text role="bodySmall" color="text2">
              {`Still waiting? Check that the PC is on the same Wi-Fi as ${siteName}, and that the code was typed before it expired.`}
            </Text>
          ) : null}
        </View>
      </Card>

      <SectionLabel>On a PC on that network</SectionLabel>
      <Card style={styles.choice}>
        <Text role="title">KinLAN is already on that PC</Text>
        <Text role="body" color="text2">
          {`Connect the PC to ${siteName}’s network and run KinLAN-Agent.exe again. When it offers to pair this network, type yes, then type yes to agree and the 6-digit code above.`}
        </Text>
      </Card>
      <Card>
        <Text role="title">First time on that PC</Text>
        <Step n={1}>{`Download KinLAN-Agent.exe from ${AGENT_PAGE}.`}</Step>
        <Step n={2}>
          Run it and approve the administrator prompt. If Windows says it protected your PC, choose
          More info, then Run anyway.
        </Step>
        <Step n={3}>
          Type yes to agree to monitor only networks you’re allowed to, then type the 6-digit code
          above.
        </Step>
        <Step n={4}>That’s all: the agent starts with the PC from now on, with nobody signed in.</Step>
        <Button
          label={linkCopied ? 'Link copied' : 'Copy the download link'}
          variant="ghost"
          onPress={copyLink}
          accessibilityHint="Copies the agent's download address, to send to the PC"
        />
      </Card>
    </FormScreen>
  );
}

function Step({ n, children }: { n: number; children: string }) {
  const styles = useStyles();
  return (
    <View style={styles.step}>
      <View style={styles.stepNumber}>
        <Text role="labelSmall">{String(n)}</Text>
      </View>
      <View style={styles.stepText}>
        <Text role="body" color="text2">
          {children}
        </Text>
      </View>
    </View>
  );
}

function Connected({ siteName, devices }: { siteName: string; devices: number | undefined }) {
  const styles = useStyles();
  return (
    <FormScreen>
      <Card style={styles.connected}>
        <StatusChip tone="ok" label="Connected" />
        <Text role="title1">{`${siteName} is connected`}</Text>
        <Text role="body" color="text2">
          The agent is measuring the network now. Every device it finds in this first scan is
          your baseline, so none of them raise a “new device” alert.
        </Text>
      </Card>
      <Card>
        {devices ? (
          <>
            <Text role="title">{`We found ${devices} ${devices === 1 ? 'device' : 'devices'}`}</Text>
            <Text role="bodySmall" color="text2">
              Review them in the Devices tab: name them and say whose they are. You can do it
              later.
            </Text>
          </>
        ) : (
          <View style={styles.scanning}>
            <Loader label="Scanning the network" />
            <Text role="bodySmall" color="text2">
              Scanning the network for devices. This takes about 15 seconds.
            </Text>
          </View>
        )}
      </Card>
      <Button label="Go to Overview" onPress={() => router.replace('/')} />
    </FormScreen>
  );
}

/** After this long with a live code and no agent, suggest what usually went wrong. */
const LONG_WAIT_MS = 3 * 60_000;

const useStyles = makeStyles(({ colors }) => ({
  codeError: { alignItems: 'center', gap: space.s3 },
  choice: { gap: space.s2 },
  codeCard: { alignItems: 'stretch', gap: space.s4, paddingVertical: space.s6 },
  digits: { flexDirection: 'row', justifyContent: 'center', gap: space.s2 },
  digit: {
    width: 44,
    height: 60,
    borderRadius: radius.inner,
    borderCurve: 'continuous',
    backgroundColor: colors.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gap: { marginLeft: space.s3 },
  expired: { opacity: 0.35 },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: space.s4 },
  waitingText: { flex: 1, gap: 2 },
  step: { flexDirection: 'row', gap: space.s3, paddingVertical: space.s1 },
  stepNumber: {
    width: 24,
    height: 24,
    borderRadius: radius.pill,
    backgroundColor: colors.raised,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepText: { flex: 1 },
  connected: { gap: space.s3 },
  scanning: { flexDirection: 'row', alignItems: 'center', gap: space.s3 },
}));
