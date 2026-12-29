'use client';

import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  useCurrentFrame,
} from 'remotion';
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
        backgroundColor: '#0f172a',
        backgroundImage:
          'radial-gradient(circle at 18% 12%, rgba(56, 189, 248, 0.14), transparent 42%), radial-gradient(circle at 85% 85%, rgba(99, 102, 241, 0.14), transparent 45%)',
        fontFamily: FONT_SANS,
        color: '#f8fafc',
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
      {/* 画面最上部の常時進捗バー */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: 10,
          backgroundColor: 'rgba(148, 163, 184, 0.18)',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: `${progress * 100}%`,
            height: '100%',
            background: 'linear-gradient(90deg, #38bdf8, #818cf8)',
          }}
        />
        {/* チャプター境界マーカー */}
        {project.chapters.map((ch) => {
          const leftPct = (ch.startSec / Math.max(1, project.totalSec)) * 100;
          return (
            <div
              key={`${ch.sceneIndex}-${ch.title}`}
              style={{
                position: 'absolute',
                top: 0,
                left: `${leftPct}%`,
                width: 3,
                height: '100%',
                backgroundColor: 'rgba(15, 23, 42, 0.85)',
              }}
            />
          );
        })}
      </div>

      {/* 常時表示ヘッダー（現在チャプター & シーン番号） */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '22px 64px 12px',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              padding: '8px 22px',
              borderRadius: 999,
              backgroundColor: 'rgba(30, 41, 59, 0.85)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              fontSize: 24,
              fontWeight: 700,
              color: '#e0f2fe',
            }}
          >
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: '50%',
                backgroundColor: '#38bdf8',
              }}
            />
            {isEndingCredit
              ? 'エンディング'
              : (activeScene?.activeChapter ?? project.config.title)}
          </div>

          {activeItem?.se && (
            <span
              style={{
                padding: '6px 14px',
                borderRadius: 999,
                backgroundColor: 'rgba(167, 139, 250, 0.18)',
                border: '1px solid rgba(167, 139, 250, 0.4)',
                color: '#ddd6fe',
                fontSize: 18,
                fontWeight: 700,
              }}
            >
              🔊 SE: {activeItem.se}
            </span>
          )}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 18,
            fontSize: 22,
            color: '#94a3b8',
            fontWeight: 600,
          }}
        >
          <span>{project.config.title}</span>
          {!isEndingCredit && activeScene && (
            <span
              style={{
                padding: '4px 14px',
                borderRadius: 8,
                backgroundColor: 'rgba(148, 163, 184, 0.14)',
                color: '#cbd5e1',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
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
          <div
            style={{
              fontSize: 64,
              fontWeight: 800,
              color: '#f8fafc',
            }}
          >
            ご視聴ありがとうございました！
          </div>
          <div
            style={{
              fontSize: 32,
              color: '#94a3b8',
            }}
          >
            {project.config.title}
          </div>
          <div
            style={{
              marginTop: 24,
              padding: '24px 48px',
              borderRadius: 20,
              backgroundColor: 'rgba(30, 41, 59, 0.85)',
              border: '1px solid rgba(148, 163, 184, 0.28)',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                fontSize: 20,
                color: '#38bdf8',
                fontWeight: 700,
                letterSpacing: '0.08em',
                marginBottom: 12,
              }}
            >
              VOICE CREDITS
            </div>
            <div
              style={{
                fontSize: 32,
                fontWeight: 700,
                color: '#f1f5f9',
              }}
            >
              {project.credits.join(' / ')}
            </div>
          </div>
        </div>
      ) : (
        activeScene && (
          <>
            <SceneView
              scene={activeScene}
              projectTitle={project.config.title}
              highlightedLines={highlightedCode[activeScene.id]}
              localFrame={Math.max(0, frame - activeScene.startFrame)}
            />
            <SubtitleOverlay
              activeItem={activeItem}
              defaultSpeaker={project.config.default_speaker}
            />
          </>
        )
      )}
    </AbsoluteFill>
  );
};
