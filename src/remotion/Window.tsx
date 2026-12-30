'use client';

import React from 'react';
import type { VideoTheme } from '../lib/style';
import { TITLE_BAR } from './fitText';

export const FONT_MONO =
  '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

/** コードと実行結果に共通の枠。見出しがなければ、枠だけを出す */
export const Window: React.FC<{
  theme: VideoTheme;
  title?: string;
  width: number;
  height: number;
  style?: React.CSSProperties;
  children: React.ReactNode;
}> = ({ theme, title, width, height, style, children }) => (
  <div
    style={{
      width,
      height,
      flexShrink: 0,
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'column',
      backgroundColor: theme.panel,
      color: theme.text,
      borderRadius: 16,
      border: `2px solid ${theme.border}`,
      boxShadow: `0 12px 32px ${theme.shadow}`,
      overflow: 'hidden',
      fontFamily: FONT_MONO,
      ...style,
    }}
  >
    {title && (
      <div
        style={{
          height: TITLE_BAR - 2,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          padding: '0 28px',
          backgroundColor: theme.panelHeader,
          color: theme.muted,
          fontSize: 24,
          fontWeight: 600,
        }}
      >
        {title}
      </div>
    )}
    {children}
  </div>
);
