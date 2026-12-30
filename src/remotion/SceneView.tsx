'use client';

import React from 'react';
import { interpolate, spring, useVideoConfig } from 'remotion';
import type { HighlightedLine, ParsedScene } from '../lib/types';
import { CodeBlockView } from './CodeBlockView';
import { fitConsole } from './fitText';

interface SceneViewProps {
  scene: ParsedScene;
  projectTitle: string;
  highlightedLines?: HighlightedLine[];
  localFrame: number;
}

const FONT_MONO =
  '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

export const SceneView: React.FC<SceneViewProps> = ({
  scene,
  projectTitle,
  highlightedLines,
  localFrame,
}) => {
  const { fps } = useVideoConfig();
  const enter = spring({
    frame: localFrame,
    fps,
    config: { damping: 18, stiffness: 130 },
  });

  if (scene.layout === 'title') {
    return (
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '40px 120px 180px',
          textAlign: 'center',
          opacity: interpolate(enter, [0, 1], [0, 1]),
          transform: `scale(${interpolate(enter, [0, 1], [0.95, 1])})`,
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 26px',
            borderRadius: 999,
            backgroundColor: 'rgba(56, 189, 248, 0.14)',
            border: '1px solid rgba(56, 189, 248, 0.4)',
            color: '#7dd3fc',
            fontSize: 26,
            fontWeight: 700,
            letterSpacing: '0.04em',
            marginBottom: 32,
          }}
        >
          {projectTitle}
        </div>

        <h1
          style={{
            margin: 0,
            fontSize: 92,
            fontWeight: 800,
            lineHeight: 1.2,
            color: '#f8fafc',
            letterSpacing: '-0.02em',
            textShadow: '0 8px 32px rgba(0, 0, 0, 0.45)',
          }}
        >
          {scene.chapterHeading ?? scene.activeChapter}
        </h1>

        <div
          style={{
            width: 140,
            height: 7,
            borderRadius: 999,
            background: 'linear-gradient(90deg, #38bdf8, #818cf8)',
            marginTop: 40,
          }}
        />

        {scene.point && (
          <div
            style={{
              marginTop: 42,
              padding: '18px 36px',
              borderRadius: 16,
              backgroundColor: 'rgba(251, 191, 36, 0.14)',
              border: '2px solid rgba(251, 191, 36, 0.45)',
              color: '#fde68a',
              fontSize: 34,
              fontWeight: 700,
            }}
          >
            💡 {scene.point}
          </div>
        )}
      </div>
    );
  }

  if (scene.layout === 'code-console') {
    const consoleText = scene.consoleOutput ?? '';
    const revealChars = Math.floor(
      interpolate(localFrame, [10, Math.min(35, 10 + consoleText.length * 3)], [0, consoleText.length], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      }),
    );

    return (
      <div
        style={{
          flex: 1,
          display: 'flex',
          gap: 36,
          padding: '24px 64px 240px',
          alignItems: 'stretch',
        }}
      >
        {/* 左：コード */}
        <div style={{ flex: 56, minWidth: 0, display: 'flex' }}>
          {scene.codeBlock && (
            <CodeBlockView
              codeBlock={scene.codeBlock}
              highlightedLines={highlightedLines}
              localFrame={localFrame}
              width={860}
            />
          )}
        </div>

        {/* 右：疑似コンソール */}
        <div
          style={{
            flex: 44,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 24,
            opacity: interpolate(enter, [0, 1], [0, 1]),
            transform: `translateX(${interpolate(enter, [0, 1], [24, 0])}px)`,
          }}
        >
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              backgroundColor: '#090d13',
              borderRadius: 20,
              border: '1px solid rgba(52, 211, 153, 0.35)',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '16px 24px',
                backgroundColor: '#111827',
                borderBottom: '1px solid rgba(52, 211, 153, 0.2)',
              }}
            >
              <span
                style={{
                  fontFamily: FONT_MONO,
                  fontSize: 22,
                  fontWeight: 700,
                  color: '#34d399',
                }}
              >
                ▶ 実行結果 (Console)
              </span>
              <span
                style={{
                  fontFamily: FONT_MONO,
                  fontSize: 16,
                  color: '#64748b',
                }}
              >
                stdout
              </span>
            </div>

            <div
              style={{
                flex: 1,
                padding: '32px 28px',
                fontFamily: FONT_MONO,
                fontSize: fitConsole(consoleText, 700, scene.point ? 395 : 505),
                tabSize: 4,
                overflowWrap: 'anywhere',
                lineHeight: 1.6,
                color: '#ecfdf5',
                whiteSpace: 'pre-wrap',
              }}
            >
              <div style={{ color: '#64748b', fontSize: 24, marginBottom: 18 }}>
                {scene.consoleTitle ?? '$ python main.py'}
              </div>
              <div style={{ color: '#34d399', fontWeight: 700 }}>
                {consoleText.slice(0, revealChars)}
                {revealChars < consoleText.length && (
                  <span style={{ opacity: 0.7 }}>▋</span>
                )}
              </div>
            </div>
          </div>

          {scene.point && (
            <div
              style={{
                padding: '20px 28px',
                borderRadius: 16,
                backgroundColor: 'rgba(251, 191, 36, 0.14)',
                border: '2px solid rgba(251, 191, 36, 0.45)',
                color: '#fde68a',
                fontSize: 30,
                fontWeight: 700,
              }}
            >
              💡 {scene.point}
            </div>
          )}
        </div>
      </div>
    );
  }

  // デフォルト: code-split（コード＋解説）
  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        gap: 36,
        padding: '24px 64px 240px',
        alignItems: 'stretch',
      }}
    >
      {/* 左：コード */}
      <div style={{ flex: 62, minWidth: 0, display: 'flex' }}>
        {scene.codeBlock && (
          <CodeBlockView
            codeBlock={scene.codeBlock}
            highlightedLines={highlightedLines}
            localFrame={localFrame}
          />
        )}
      </div>

      {/* 右：解説パネル */}
      <div
        style={{
          flex: 38,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 28,
          opacity: interpolate(enter, [0, 1], [0, 1]),
          transform: `translateX(${interpolate(enter, [0, 1], [24, 0])}px)`,
        }}
      >
        <div
          style={{
            padding: '32px 32px',
            borderRadius: 20,
            backgroundColor: 'rgba(30, 41, 59, 0.72)',
            border: '1px solid rgba(148, 163, 184, 0.22)',
            display: 'flex',
            flexDirection: 'column',
            gap: 20,
          }}
        >
          <span
            style={{
              fontSize: 20,
              fontWeight: 700,
              color: '#38bdf8',
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
            }}
          >
            CHAPTER
          </span>
          <h2
            style={{
              margin: 0,
              fontSize: 44,
              fontWeight: 800,
              color: '#f8fafc',
              lineHeight: 1.3,
            }}
          >
            {scene.activeChapter}
          </h2>
          {scene.codeBlock && scene.codeBlock.highlightLines.length > 0 && (
            <div
              style={{
                fontSize: 24,
                color: '#cbd5e1',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: '50%',
                  backgroundColor: '#38bdf8',
                  display: 'inline-block',
                }}
              />
              注目行: {scene.codeBlock.highlightLines.join(', ')} 行目
            </div>
          )}
        </div>

        {scene.point && (
          <div
            style={{
              padding: '28px 32px',
              borderRadius: 20,
              background:
                'linear-gradient(135deg, rgba(251, 191, 36, 0.18), rgba(245, 158, 11, 0.08))',
              border: '2px solid rgba(251, 191, 36, 0.5)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              boxShadow: '0 16px 36px rgba(0, 0, 0, 0.25)',
            }}
          >
            <span
              style={{
                fontSize: 20,
                fontWeight: 800,
                color: '#fbbf24',
                letterSpacing: '0.08em',
              }}
            >
              POINT
            </span>
            <div
              style={{
                fontSize: 34,
                fontWeight: 700,
                color: '#fef3c7',
                lineHeight: 1.4,
              }}
            >
              {scene.point}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
