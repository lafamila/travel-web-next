'use client';

import { useEffect, useRef, useState } from 'react';
import { reverseTravelAddress } from '@/lib/api';

export function useAddressLookup(onAddress: (value: string) => void) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'found' | 'empty' | 'error'>('idle');
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  function reset() {
    active.current?.abort();
    active.current = null;
    setStatus('idle');
  }

  async function lookup(latitude: number, longitude: number) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setStatus('loading');
    try {
      const { address } = await reverseTravelAddress(latitude, longitude, controller.signal);
      if (controller.signal.aborted) return;
      if (address) onAddress(address);
      setStatus(address ? 'found' : 'empty');
    } catch {
      if (!controller.signal.aborted) setStatus('error');
    }
  }
  return { status, reset, lookup };
}
