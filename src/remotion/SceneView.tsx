'use client';

import React from 'react';
import { interpolate, spring, useVideoConfig } from 'remotion';
import { alpha, type StyleConfig, type VideoTheme } from '../lib/style';
import type { HighlightedLine, ParsedScene } from '../lib/types';
import { CodeBlockView } from './CodeBlockView';
import { ConsoleView } from './ConsoleView';
import { AREA_WIDTH, planCodeConsole, WINDOW_GAP, WINDOW_HEIGHT } from './fitText';

interface SceneViewProps {
  scene: ParsedScene;
  previousScene?: ParsedScene;
  projectTitle: string;
  highlightedLines?: HighlightedLine[];
  localFrame: number;
  theme: VideoTheme;
  style: StyleConfig;
}

export const SceneView: React.FC<SceneViewProps> = ({
  scene,
  previousScene,
  projectTitle,
  highlightedLines,
  localFrame,
  theme,
  style,
}) => {
  const { fps } = useVideoConfig();
  const enter = spring({ frame: localFrame, fps, config: { damping: 20, stiffness: 130 } });

  if (scene.layout === 'title') {
    const heading = scene.chapterHeading ?? scene.activeChapter;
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
          opacity: enter,
          transform: `scale(${interpolate(enter, [0, 1], [0.97, 1])})`,
        }}
      >
        {projectTitle !== heading && (
          <div style={{ color: theme.accent, fontSize: 32, fontWeight: 700, marginBottom: 28 }}>
            {projectTitle}
          </div>
        )}
        <h1
          style={{
            margin: 0,
            fontSize: 92,
            fontWeight: 800,
            lineHeight: 1.25,
            color: theme.onBackground,
          }}
        >
          {heading}
        </h1>
        {scene.point && (
          <div
            style={{
              marginTop: 52,
              padding: '20px 40px',
              borderRadius: 16,
              backgroundColor: theme.panel,
              border: `3px solid ${theme.highlight}`,
              color: theme.text,
              fontSize: 40,
              fontWeight: 700,
            }}
          >
            {scene.point}
          </div>
        )}
      </div>
    );
  }

  // 同じコード・同じ結果が続くときは、画面を動かさない
  const previous = previousScene?.layout === scene.layout ? previousScene : undefined;
  const sameConsole =
    previous?.consoleOutput === scene.consoleOutput && previous?.consoleTitle === scene.consoleTitle;
  const sameCode =
    previous?.codeBlock !== undefined &&
    previous.codeBlock.code === scene.codeBlock?.code &&
    previous.codeBlock.title === scene.codeBlock?.title;

  const showConsole = scene.layout === 'code-console';
  const output = scene.consoleOutput ?? '';
  const plan = showConsole
    ? scene.codeBlock
      ? planCodeConsole(
          scene.codeBlock.code.split('\n'),
          [...(scene.consoleTitle ? [scene.consoleTitle] : []), ...output.split('\n')],
        )
      : planCodeConsole([''], [scene.consoleTitle ?? '', ...output.split('\n')])
    : undefined;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '14px 64px 0', gap: 18 }}>
      <div
        style={{
          height: WINDOW_HEIGHT,
          display: 'flex',
          flexDirection: plan?.stacked ? 'column' : 'row',
          gap: plan?.stacked ? 20 : WINDOW_GAP,
        }}
      >
        {scene.codeBlock && (
          <CodeBlockView
            codeBlock={scene.codeBlock}
            highlightedLines={highlightedLines}
            localFrame={localFrame}
            theme={theme}
            width={plan?.code.width ?? AREA_WIDTH}
            height={plan?.code.height ?? WINDOW_HEIGHT}
            maxFontSize={plan?.stacked ? 36 : undefined}
            showLineNumbers={style.show_line_numbers && scene.codeBlock.lang !== 'text'}
            continued={sameCode}
            previousHighlight={sameCode ? previous?.codeBlock?.highlightLines : undefined}
          />
        )}
        {plan && (
          <ConsoleView
            output={output}
            command={scene.consoleTitle}
            highlightLines={scene.consoleHighlightLines ?? []}
            localFrame={localFrame}
            theme={theme}
            width={scene.codeBlock ? plan.console.width : AREA_WIDTH}
            height={scene.codeBlock ? plan.console.height : WINDOW_HEIGHT}
            fontSize={plan.console.fontSize}
            continued={sameConsole && previous !== undefined}
          />
        )}
      </div>

      {scene.point && (
        <div
          style={{
            alignSelf: 'flex-start',
            display: 'flex',
            alignItems: 'center',
            gap: 20,
            height: 74,
            boxSizing: 'border-box',
            padding: '0 32px 0 24px',
            borderRadius: 12,
            backgroundColor: theme.panel,
            borderLeft: `10px solid ${theme.highlight}`,
            boxShadow: `0 6px 18px ${theme.shadow}`,
            opacity: previous?.point === scene.point ? 1 : enter,
          }}
        >
          <span
            style={{
              padding: '4px 14px',
              borderRadius: 8,
              backgroundColor: alpha(theme.highlight, 0.18),
              color: theme.highlight,
              fontSize: 24,
              fontWeight: 800,
              whiteSpace: 'nowrap',
            }}
          >
            ポイント
          </span>
          <span style={{ color: theme.text, fontSize: 36, fontWeight: 700 }}>{scene.point}</span>
        </div>
      )}
    </div>
  );
};
