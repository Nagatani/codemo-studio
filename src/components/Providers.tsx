'use client';

import type { ReactNode } from 'react';
import { LetforgeProvider, ToastProvider } from '../letforge';

export function Providers({ children }: { children: ReactNode }) {
  return (
    <LetforgeProvider
      initial={{ preset: 'minimal', mode: 'dark' }}
      storageKey="codemo-studio-theme"
    >
      <ToastProvider>{children}</ToastProvider>
    </LetforgeProvider>
  );
}
