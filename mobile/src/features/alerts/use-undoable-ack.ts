import { useCallback, useEffect, useRef, useState } from 'react';

import { haptics } from '@/haptics';

/** How long "Undo" stays offered before the acknowledgement is sent. */
export const UNDO_MS = 5_000;

type Ack = { mutate: (id: string, opts?: { onSuccess?: () => void; onError?: () => void }) => void };

/**
 * Acknowledge with Undo, on the existing ack API (which has no "un-acknowledge"): the alert leaves
 * the list at once, and the request is sent only after 5 seconds without Undo. A second
 * acknowledgement, or leaving the screen, sends the waiting one straight away, so nothing is lost.
 */
export function useUndoableAck(ack: Ack) {
  /** Alerts hidden from the open list: waiting for Undo, or sent and waiting for the refetch. */
  const [hidden, setHidden] = useState<string[]>([]);
  /** The one alert Undo would bring back. */
  const [offer, setOffer] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waiting = useRef<string | null>(null);
  const ackRef = useRef(ack);
  useEffect(() => {
    ackRef.current = ack;
  }, [ack]);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const id = waiting.current;
    waiting.current = null;
    if (!id) return;
    ackRef.current.mutate(id, {
      onSuccess: haptics.confirm,
      onError: () => {
        haptics.reject();
        setHidden((h) => h.filter((x) => x !== id)); // back in the list, with the error below it
      },
    });
  }, []);

  const acknowledge = useCallback(
    (id: string) => {
      flush();
      waiting.current = id;
      setHidden((h) => (h.includes(id) ? h : [...h, id]));
      setOffer(id);
      timer.current = setTimeout(() => {
        flush();
        setOffer((o) => (o === id ? null : o));
      }, UNDO_MS);
    },
    [flush],
  );

  const undo = useCallback(() => {
    const id = waiting.current;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    waiting.current = null;
    setOffer(null);
    if (id) setHidden((h) => h.filter((x) => x !== id));
    haptics.tick();
  }, []);

  // Leaving the screen sends what's waiting.
  useEffect(() => flush, [flush]);

  return { hidden, offer, acknowledge, undo };
}
