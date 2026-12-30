'use client';

import React from 'react';
import { interpolate } from 'remotion';
import { alpha, type VideoTheme } from '../lib/style';
import { Window } from './Window';

interface ConsoleViewProps {
  output: string;
  /** 打ったコマンドなど、結果の上に出す行 */
  command?: string;
  highlightLines: number[];
  localFrame: number;
  theme: VideoTheme;
  width: number;
  height: number;
  fontSize: number;
  /** 前のシーンと同じ結果なら、打ち込む動きを付けない */
  continued: boolean;
}

const ERROR_LINE = /エラー|\berror\b|exception|traceback/i;

export const ConsoleView: React.FC<ConsoleViewProps> = ({
  output,
  command,
  highlightLines,
  localFrame,
  theme,
  width,
  height,
  fontSize,
  continued,
}) => {
  const visible = continued
    ? output.length
    : Math.floor(
        interpolate(localFrame, [8, 8 + Math.min(25, output.length * 3)], [0, output.length], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        }),
      );
  let offset = 0;

  return (
    <Window theme={theme} title={command?.startsWith('$') ? 'ターミナル' : '実行結果'} width={width} height={height}>
      <div
        style={{
          flex: 1,
          padding: '14px 0',
          fontSize,
          lineHeight: 1.5,
          tabSize: 4,
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
        }}
      >
        {command && <div style={{ padding: '0 28px 0 26px', color: theme.panel.muted }}>{command}</div>}
        {output.split('\n').map((line, index) => {
          const shown = line.slice(0, Math.max(0, visible - offset));
          offset += line.length + 1;
          const marked = highlightLines.includes(index + 1);
          return (
            <div
              key={index}
              style={{
                padding: '0 28px 0 20px',
                borderLeft: `6px solid ${marked ? theme.panel.accent : 'transparent'}`,
                backgroundColor: marked ? alpha(theme.panel.accent, 0.18) : 'transparent',
                color: ERROR_LINE.test(line) ? theme.panel.error : theme.panel.text,
                fontWeight: 600,
                opacity: highlightLines.length === 0 || marked ? 1 : 0.55,
              }}
            >
              {shown || '\u00A0'}
            </div>
          );
        })}
      </div>
    </Window>
  );
};
