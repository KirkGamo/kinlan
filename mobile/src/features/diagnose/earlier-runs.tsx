import { useState } from 'react';
import { View } from 'react-native';

import type { Command } from '@/api/devices';
import type { DiagnoseResult } from '@/api/diagnose';
import { GroupedSection, Row, Sheet, StatusChip, Text } from '@/components/ui';
import { day } from '@/features/overview/model';
import { makeStyles, space } from '@/theme';

import { ChecksSection, RUNGS } from './checks';

/**
 * Earlier finished runs as a grouped list: what happened, then when, with a one-word chip. Each
 * run kept its six results, so a tap opens that run's checks in a sheet.
 */
export function EarlierRuns({ runs }: { runs: Command[] }) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Command | null>(null);
  if (!runs.length) return null;
  const r = picked?.result as DiagnoseResult | null | undefined;
  const root = r?.root_cause_step;
  const failed = r?.steps.find((s) => s.n === root);
  return (
    <>
      <GroupedSection header="Earlier">
        {runs.map((c) => {
          const res = c.result as DiagnoseResult | null;
          const cause = res?.root_cause_step;
          const when = c.finished_at ? day(c.finished_at) : '—';
          return (
            <Row
              key={c.id}
              title={cause ? `Failed at ${RUNGS[cause - 1]}` : 'All six passed'}
              subtitle={when}
              end={<StatusChip tone={cause ? 'down' : 'ok'} label={cause ? 'Failed' : 'Healthy'} />}
              onPress={
                res
                  ? () => {
                      setPicked(c);
                      setOpen(true);
                    }
                  : undefined
              }
              accessibilityLabel={`${c.finished_at ? day(c.finished_at) : 'Unknown time'}: ${cause ? `failed at ${RUNGS[cause - 1]}` : 'all six checks passed'}`}
              accessibilityHint={res ? 'Shows that run’s six checks' : undefined}
            />
          );
        })}
      </GroupedSection>
      <Sheet
        open={open && !!r}
        onClose={() => setOpen(false)}
        detents={['medium', 'large']}
        title={failed ? failed.summary || (r?.summary ?? '') : 'Everything checks out'}
        meta={
          <View style={styles.meta}>
            <StatusChip tone={root ? 'down' : 'ok'} label={root ? `Step ${root} failed` : 'Healthy'} />
            {picked?.finished_at ? (
              <Text role="footnote" color="text2" tabular>
                {`Checked ${day(picked.finished_at)}`}
              </Text>
            ) : null}
          </View>
        }>
        <ChecksSection result={r ?? undefined} running={false} detail={false} animate={false} />
      </Sheet>
    </>
  );
}

const useStyles = makeStyles(() => ({
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.s2 },
}));
