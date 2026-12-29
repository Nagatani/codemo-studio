'use client';

import React from 'react';
import { interpolate, useCurrentFrame } from 'remotion';
import type { SubtitleSegment, TimelineItem } from '../lib/types';

interface SubtitleOverlayProps {
  activeItem?: TimelineItem;
  defaultSpeaker: string;
}

const MAX_CHARS_PER_LINE = 24;

/**
 * セグメント配列を 20〜25文字程度で自動改行した行配列に分割する
 */
function wrapSubtitleSegments(
  segments: SubtitleSegment[],
  maxChars = MAX_CHARS_PER_LINE,
): SubtitleSegment[][] {
  const lines: SubtitleSegment[][] = [[]];
  let currentLineLen = 0;

  for (const seg of segments) {
    let remaining = seg.text;
    while (remaining.length > 0) {
      const spaceLeft = maxChars - currentLineLen;
      if (remaining.length <= spaceLeft) {
        lines[lines.length - 1].push({ text: remaining, kind: seg.kind });
        currentLineLen += remaining.length;
        remaining = '';
      } else {
        // 句読点やスペースが近ければそこで折り返す
        let splitAt = spaceLeft;
        if (splitAt <= 0) {
          lines.push([]);
          currentLineLen = 0;
          continue;
        }
        const slice = remaining.slice(0, splitAt);
        const punctIdx = Math.max(
          slice.lastIndexOf('、'),
          slice.lastIndexOf('。'),
          slice.lastIndexOf('！'),
          slice.lastIndexOf('？'),
          slice.lastIndexOf(' '),
        );
        if (punctIdx >= Math.floor(maxChars * 0.45)) {
          splitAt = punctIdx + 1;
        }
        const head = remaining.slice(0, splitAt);
        if (head.length > 0) {
          lines[lines.length - 1].push({ text: head, kind: seg.kind });
        }
        remaining = remaining.slice(splitAt);
        if (remaining.length > 0) {
          lines.push([]);
          currentLineLen = 0;
        }
      }
    }
  }

  return lines.filter((l) => l.length > 0);
}

export const SubtitleOverlay: React.FC<SubtitleOverlayProps> = ({
  activeItem,
  defaultSpeaker,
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
  const showSpeakerBadge = activeItem.speaker !== defaultSpeaker;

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
          backgroundColor: 'rgba(15, 23, 42, 0.9)',
          border: '2px solid rgba(148, 163, 184, 0.3)',
          borderRadius: 20,
          padding: '22px 44px',
          boxShadow: '0 16px 40px rgba(0, 0, 0, 0.5)',
          textAlign: 'center',
        }}
      >
        {showSpeakerBadge && (
          <div
            style={{
              position: 'absolute',
              top: -22,
              left: 28,
              backgroundColor: '#0284c7',
              color: '#f8fafc',
              fontSize: 20,
              fontWeight: 700,
              padding: '4px 18px',
              borderRadius: 999,
              boxShadow: '0 6px 16px rgba(2, 132, 199, 0.45)',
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
            color: '#f8fafc',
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
                        color: '#fde047',
                        textShadow: '0 2px 12px rgba(253, 224, 71, 0.35)',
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
                        color: '#7dd3fc',
                        backgroundColor: 'rgba(56, 189, 248, 0.16)',
                        border: '1px solid rgba(56, 189, 248, 0.32)',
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
