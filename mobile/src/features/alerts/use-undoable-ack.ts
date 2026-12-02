import { useCallback, useEffect, useRef, useState } from 'react';

import { haptics } from '@/haptics';

/** How long "Undo" stays offered before the acknowledgement is sent. */
export const UNDO_MS = 5_000;

type AckMany = { mutate: (ids: string[], opts?: { onSuccess?: () => void; onError?: () => void }) => void };
/** What Undo would bring back: one alert, a group of repeats, or a selection. */
export type Offer = { ids: string[]; title: string };

/**
 * Acknowledge with Undo, on the ack API (which has no "un-acknowledge"): the alerts leave the
 * list at once, and the request is sent only after 5 seconds without Undo. One batch (a swipe, a
 * group, a day, a selection) is one request and one Undo. A second batch, or leaving the screen,
 * sends the waiting one straight away, so nothing is lost.
 */
export function useUndoableAck(ack: AckMany) {
  /** Alerts hidden from the open list: waiting for Undo, or sent and waiting for the refetch. */
  const [hidden, setHidden] = useState<string[]>([]);
  /** The batch Undo would bring back. */
  const [offer, setOffer] = useState<Offer | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waiting = useRef<string[] | null>(null);
  const ackRef = useRef(ack);
  useEffect(() => {
    ackRef.current = ack;
  }, [ack]);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const ids = waiting.current;
    waiting.current = null;
    if (!ids?.length) return;
    ackRef.current.mutate(ids, {
      onSuccess: haptics.confirm,
      onError: () => {
        haptics.reject();
        setHidden((h) => h.filter((x) => !ids.includes(x))); // back in the list, with the error below it
      },
    });
  }, []);

  const acknowledge = useCallback(
    (ids: string[], title: string) => {
      if (!ids.length) return;
      flush();
      const batch: Offer = { ids, title };
      waiting.current = ids;
      setHidden((h) => [...h, ...ids.filter((id) => !h.includes(id))]);
      setOffer(batch);
      timer.current = setTimeout(() => {
        flush();
        setOffer((o) => (o === batch ? null : o));
      }, UNDO_MS);
    },
    [flush],
  );

  const undo = useCallback(() => {
    const ids = waiting.current ?? [];
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    waiting.current = null;
    setOffer(null);
    if (ids.length) setHidden((h) => h.filter((x) => !ids.includes(x)));
    haptics.tick();
  }, []);

  // Leaving the screen sends what's waiting.
  useEffect(() => flush, [flush]);

  return { hidden, offer, acknowledge, undo };
}
