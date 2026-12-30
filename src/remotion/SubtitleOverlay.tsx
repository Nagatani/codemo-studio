'use client';

import React from 'react';
import { interpolate, useCurrentFrame } from 'remotion';
import { alpha, type VideoTheme } from '../lib/style';
import type { SubtitleSegment, TimelineItem } from '../lib/types';

interface SubtitleOverlayProps {
  activeItem?: TimelineItem;
  defaultSpeaker: string;
  showSpeaker: boolean;
  theme: VideoTheme;
}

/** 1行の最大幅（全角の文字数） */
const MAX_LINE_WIDTH = 31;

function charWidth(ch: string): number {
  return /[\x20-\x7e]/.test(ch) ? 0.6 : 1;
}

/** 折り返しの単位。コードは途中で切らず、文は単語ごとに分ける */
function toTokens(segments: SubtitleSegment[]): Array<SubtitleSegment & { width: number }> {
  const words = new Intl.Segmenter('ja', { granularity: 'word' });
  return segments.flatMap((seg) => {
    const parts = seg.kind === 'code' ? [seg.text] : Array.from(words.segment(seg.text), (w) => w.segment);
    return parts.map((text) => {
      const width = Array.from(text).reduce((n, ch) => n + charWidth(ch), 0);
      return { text, kind: seg.kind, width: seg.kind === 'code' ? width * 0.86 + 0.9 : width };
    });
  });
}

/**
 * 字幕を行に分ける。1行に収まらなければ、句読点の後ろや真ん中に近い単語の切れ目で折り返す
 */
function wrapSubtitleSegments(segments: SubtitleSegment[]): SubtitleSegment[][] {
  const tokens = toTokens(segments);
  const total = tokens.reduce((n, t) => n + t.width, 0);
  if (total <= MAX_LINE_WIDTH) return [segments];

  const lineCount = Math.ceil(total / MAX_LINE_WIDTH);
  const lines: SubtitleSegment[][] = [];
  let rest = tokens;
  for (let left = lineCount; left > 1; left--) {
    const restWidth = rest.reduce((n, t) => n + t.width, 0);
    let width = 0;
    let best = 1;
    let bestScore = Infinity;
    for (let i = 1; i < rest.length; i++) {
      width += rest[i - 1].width;
      if (width > MAX_LINE_WIDTH) break;
      let score = Math.abs(width - restWidth / left);
      if (/[、。！？]$/.test(rest[i - 1].text)) score -= 7;
      // 句読点・閉じかっこ・助詞・「目」などを行の先頭に置かない
      const afterBreak = /[、。！？」）]$/.test(rest[i - 1].text);
      if (/^[、。！？」）]$/.test(rest[i].text)) score += 20;
      else if (!afterBreak && /^([ぁ-ん]{1,3}|[行目つ個回番]+)$/.test(rest[i].text)) score += 9;
      if (/[「（]$/.test(rest[i - 1].text)) score += 9;
      if (restWidth - width > MAX_LINE_WIDTH * (left - 1)) score += 50;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    lines.push(rest.slice(0, best));
    rest = rest.slice(best);
  }
  lines.push(rest);
  return lines;
}

export const SubtitleOverlay: React.FC<SubtitleOverlayProps> = ({
  activeItem,
  defaultSpeaker,
  showSpeaker,
  theme,
}) => {
  const frame = useCurrentFrame();

  if (!activeItem || activeItem.kind !== 'dialogue') {
    return null;
  }

  const itemLocalFrame = frame - activeItem.startFrame;
  const opacity = interpolate(itemLocalFrame, [0, 5], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const translateY = interpolate(itemLocalFrame, [0, 6], [10, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const wrappedLines = wrapSubtitleSegments(activeItem.segments);
  // 声が替わったことは、枠の色だけで示す
  const otherSpeaker = activeItem.speaker !== defaultSpeaker;

  return (
    <div
      style={{
        position: 'absolute',
        left: 72,
        right: 72,
        bottom: 40,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        pointerEvents: 'none',
        opacity,
        transform: `translateY(${translateY}px)`,
      }}
    >
      <div
        style={{
          position: 'relative',
          maxWidth: 1520,
          minWidth: 720,
          backgroundColor: theme.subtitle,
          border: `3px solid ${otherSpeaker ? theme.accent : theme.border}`,
          borderRadius: 20,
          padding: '22px 44px',
          boxShadow: `0 10px 28px ${theme.shadow}`,
          textAlign: 'center',
        }}
      >
        {showSpeaker && otherSpeaker && (
          <div
            style={{
              position: 'absolute',
              top: -22,
              left: 28,
              backgroundColor: theme.panel,
              border: `2px solid ${theme.accent}`,
              color: theme.accent,
              fontSize: 20,
              fontWeight: 700,
              padding: '4px 18px',
              borderRadius: 999,
            }}
          >
            {activeItem.speaker}
          </div>
        )}

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            fontSize: 42,
            lineHeight: 1.42,
            fontWeight: 700,
            color: theme.text,
            letterSpacing: '0.02em',
          }}
        >
          {wrappedLines.map((line, lineIdx) => (
            <div key={lineIdx}>
              {line.map((seg, segIdx) => {
                if (seg.kind === 'bold') {
                  return (
                    <span
                      key={segIdx}
                      style={{
                        color: theme.highlight,
                      }}
                    >
                      {seg.text}
                    </span>
                  );
                }
                if (seg.kind === 'code') {
                  return (
                    <span
                      key={segIdx}
                      style={{
                        fontFamily:
                          '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
                        fontSize: 36,
                        color: theme.accent,
                        backgroundColor: alpha(theme.accent, 0.14),
                        border: `1px solid ${alpha(theme.accent, 0.35)}`,
                        padding: '2px 12px',
                        borderRadius: 10,
                        margin: '0 4px',
                      }}
                    >
                      {seg.text}
                    </span>
                  );
                }
                return <span key={segIdx}>{seg.text}</span>;
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
