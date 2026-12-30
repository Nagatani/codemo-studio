'use client';

import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  useCurrentFrame,
} from 'remotion';
import { alpha, resolveTheme } from '../lib/style';
import type { HighlightedCodeMap, ParsedProject } from '../lib/types';
import { SceneView } from './SceneView';
import { SubtitleOverlay } from './SubtitleOverlay';

export type CodemoVideoProps = {
  project: ParsedProject;
  highlightedCode: HighlightedCodeMap;
  /** BGMファイルが存在する場合の配信URL（例: /api/assets/bgm/lofi_study.mp3） */
  bgmUrl?: string;
  /** MP4レンダリング時のAPIオリジン（例: http://127.0.0.1:3000）。ブラウザプレビュー時は空文字 */
  assetBaseUrl?: string;
};

const FONT_SANS =
  '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", system-ui, -apple-system, sans-serif';

export const CodemoVideo: React.FC<CodemoVideoProps> = ({
  project,
  highlightedCode,
  bgmUrl,
  assetBaseUrl = '',
}) => {
  const frame = useCurrentFrame();
  const progress = Math.min(1, Math.max(0, frame / Math.max(1, project.totalFrames - 1)));

  const { style } = project.config;
  const theme = resolveTheme(style);

  const resolveUrl = (url: string) =>
    url.startsWith('http://') || url.startsWith('https://')
      ? url
      : `${assetBaseUrl}${url}`;

  // エンディングクレジット判定
  const isEndingCredit =
    project.endingCreditStartFrame !== undefined &&
    frame >= project.endingCreditStartFrame;

  // 現在フレームに該当するシーンを検索
  const activeScene =
    project.scenes.find(
      (s) => frame >= s.startFrame && frame < s.startFrame + s.durationFrames,
    ) ?? project.scenes[project.scenes.length - 1];

  // 現在フレームに該当するタイムラインアイテムを検索
  const activeItem = activeScene?.items.find(
    (item) => frame >= item.startFrame && frame < item.startFrame + item.durationFrames,
  );

  const endingLocalFrame =
    project.endingCreditStartFrame !== undefined
      ? frame - project.endingCreditStartFrame
      : 0;

  // 同期済み音声を持つ全セリフとSEイベントを抽出
  const allItems = project.scenes.flatMap((scene) => scene.items);
  const dialogueItems = allItems.filter((item) => item.kind === 'dialogue');
  const audioItems = dialogueItems.filter((item) => Boolean(item.audioUrl));
  const seItems = allItems.filter((item) => Boolean(item.se));

  // ナレーション中のBGMダッキング（前後6フレームで滑らかに音量調整＋末尾15フレームでフェードアウト）
  const baseBgmVolume = Math.max(0, Math.min(1, project.config.bgm_volume ?? 0.15));
  const duckedBgmVolume = baseBgmVolume * 0.35;
  const computeBgmVolume = (f: number): number => {
    const fadeOut = interpolate(
      f,
      [Math.max(0, project.totalFrames - 15), project.totalFrames],
      [1, 0],
      { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
    );

    let duckFactor = 0; // 0 = 通常音量, 1 = 最大ダッキング
    const ramp = 6;
    for (const d of dialogueItems) {
      const start = d.startFrame;
      const end = d.startFrame + d.durationFrames;
      if (f >= start && f <= end) {
        duckFactor = 1;
        break;
      }
      if (f >= start - ramp && f < start) {
        duckFactor = Math.max(duckFactor, (f - (start - ramp)) / ramp);
      } else if (f > end && f <= end + ramp) {
        duckFactor = Math.max(duckFactor, 1 - (f - end) / ramp);
      }
    }

    const vol = baseBgmVolume - (baseBgmVolume - duckedBgmVolume) * duckFactor;
    return Math.max(0, vol * fadeOut);
  };

  return (
    <AbsoluteFill
      style={{
        backgroundColor: theme.background[0],
        backgroundImage: [
          ...(style.background_glow
            ? [`radial-gradient(circle at 15% 8%, ${alpha(theme.accent, 0.1)}, transparent 45%)`]
            : []),
          ...(theme.background.length > 1
            ? [`linear-gradient(135deg, ${theme.background.join(', ')})`]
            : []),
        ].join(', ') || undefined,
        fontFamily: FONT_SANS,
        color: theme.onBackground,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* BGM 自動ループ再生（ナレーション中ダッキング対応） */}
      {bgmUrl && baseBgmVolume > 0 && (
        <Audio
          src={resolveUrl(bgmUrl)}
          loop
          volume={computeBgmVolume}
        />
      )}

      {/* 効果音（[SE: ...]）トラック */}
      {seItems.map((item) => (
        <Sequence
          key={`se-${item.id}-${item.se}-${item.startFrame}`}
          from={item.startFrame}
          durationInFrames={45}
        >
          <Audio
            src={resolveUrl(`/api/assets/se/${encodeURIComponent(item.se!)}`)}
            volume={0.55}
          />
        </Sequence>
      ))}

      {/* 同期済みVOICEVOX音声トラック */}
      {audioItems.map((item) => (
        <Sequence
          key={`${item.id}-${item.audioHash ?? item.startFrame}`}
          from={item.startFrame}
          durationInFrames={item.durationFrames}
        >
          <Audio src={resolveUrl(item.audioUrl!)} />
        </Sequence>
      ))}
      {/* 進捗バー。区切りはチャプターの始まり */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: 10,
          flexShrink: 0,
          backgroundColor: style.show_progress ? alpha(theme.accent, 0.2) : 'transparent',
        }}
      >
        {style.show_progress && (
          <>
            <div style={{ width: `${progress * 100}%`, height: '100%', backgroundColor: theme.accent }} />
            {project.chapters
              .filter((ch) => ch.startSec > 0)
              .map((ch) => (
                <div
                  key={`${ch.sceneIndex}-${ch.title}`}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: `${(ch.startSec / Math.max(1, project.totalSec)) * 100}%`,
                    width: 5,
                    height: '100%',
                    backgroundColor: theme.background[0],
                  }}
                />
              ))}
          </>
        )}
      </div>

      {/* いま何の話をしているか。見出しの場面では、本文と重なるので出さない */}
      <div
        style={{
          height: 74,
          flexShrink: 0,
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 32,
          padding: '12px 64px 0',
        }}
      >
        <div style={{ fontSize: 34, fontWeight: 800, color: theme.onBackground }}>
          {style.show_chapter && !isEndingCredit && activeScene?.layout !== 'title' && activeScene?.activeChapter}
        </div>
        <div style={{ display: 'flex', gap: 24, fontSize: 24, fontWeight: 600, opacity: 0.75 }}>
          {style.show_video_title && <span>{project.config.title}</span>}
          {style.show_scene_number && !isEndingCredit && activeScene && (
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>
              {activeScene.index + 1} / {project.scenes.length}
            </span>
          )}
        </div>
      </div>

      {/* メインエリア：シーン本体 or エンディングクレジット */}
      {isEndingCredit ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 32,
            padding: '0 120px 80px',
            opacity: interpolate(endingLocalFrame, [0, 15], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            }),
          }}
        >
          <div style={{ fontSize: 60, fontWeight: 800 }}>{style.ending_message}</div>
          <div style={{ fontSize: 26, opacity: 0.75 }}>音声: {project.credits.join(' / ')}</div>
        </div>
      ) : (
        activeScene && (
          <>
            <SceneView
              scene={activeScene}
              previousScene={project.scenes[activeScene.index - 1]}
              theme={theme}
              style={style}
              projectTitle={project.config.title}
              highlightedLines={highlightedCode[activeScene.id]}
              localFrame={Math.max(0, frame - activeScene.startFrame)}
            />
            <SubtitleOverlay
              activeItem={activeItem}
              defaultSpeaker={project.config.default_speaker}
              showSpeaker={style.show_speaker}
              theme={theme}
            />
          </>
        )
      )}
    </AbsoluteFill>
  );
};
