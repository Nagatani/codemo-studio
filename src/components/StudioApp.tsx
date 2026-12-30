'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import {
  Badge,
  Button,
  Divider,
  PRESET_NAMES,
  ProgressBar,
  Select,
  Slider,
  Tabs,
  useLetforge,
  useToast,
  type SelectOption,
  type TabItem,
} from '../letforge';
import { DEFAULT_MARKDOWN } from '../lib/defaultMarkdown';
import { formatTimestamp, parseCodemoMarkdown } from '../lib/parser';
import { highlightProjectScenes } from '../lib/shiki';
import { resolveTheme } from '../lib/style';
import {
  VIDEO_FPS,
  VIDEO_HEIGHT,
  VIDEO_WIDTH,
  type HighlightedCodeMap,
  type SceneTimingOverride,
  type SyncedAudioEntry,
} from '../lib/types';
import { CodemoVideo, type CodemoVideoProps } from '../remotion/CodemoVideo';
import styles from './StudioApp.module.css';

interface SpeakerItem {
  id: number;
  speakerName: string;
  styleName: string;
  label: string;
}

interface RenderJobState {
  id: string;
  status: 'queued' | 'rendering' | 'done' | 'error';
  progress: number;
  stage: string;
  fileName: string;
  outputPath: string;
  downloadUrl?: string;
  error?: string;
}

const PRESET_OPTIONS: SelectOption[] = PRESET_NAMES.map((name) => ({
  value: name,
  label: `Theme: ${name}`,
}));

const ENGINE_PRESET_URLS = [
  { label: 'Nemo (50121)', url: 'http://localhost:50121' },
  { label: 'VOICEVOX (50021)', url: 'http://localhost:50021' },
] as const;

const LAYOUT_BADGE_VARIANT = {
  title: 'accent',
  'code-split': 'info',
  'code-console': 'success',
} as const;

export function StudioApp() {
  const [markdown, setMarkdown] = useState<string>(DEFAULT_MARKDOWN);
  const [sceneOverrides, setSceneOverrides] = useState<
    Record<string, SceneTimingOverride>
  >({});
  const [highlightedCode, setHighlightedCode] = useState<HighlightedCodeMap>({});
  const [currentFrame, setCurrentFrame] = useState<number>(0);

  // VOICEVOX 連携状態（デフォルトは docker-compose の VOICEVOX Nemo: 50121）
  const [voicevoxUrl, setVoicevoxUrl] = useState<string>('http://localhost:50121');
  const [engineAvailable, setEngineAvailable] = useState<boolean | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [speakers, setSpeakers] = useState<SpeakerItem[]>([]);
  const [selectedSpeakerId, setSelectedSpeakerId] = useState<string>('');
  const [auditionText, setAuditionText] = useState<string>(
    'こんにちは！Pythonの変数について分かりやすく解説します。',
  );
  const [isLoadingSpeakers, setIsLoadingSpeakers] = useState<boolean>(false);
  const [isSyncingAudio, setIsSyncingAudio] = useState<boolean>(false);
  const [isAuditioning, setIsAuditioning] = useState<boolean>(false);
  const [syncedAudioMap, setSyncedAudioMap] = useState<
    Record<string, SyncedAudioEntry>
  >({});
  const [lastSyncStats, setLastSyncStats] = useState<{
    cacheHits: number;
    generatedCount: number;
  } | null>(null);

  // BGM アセット & MP4 書き出しジョブ状態
  const [availableBgmFiles, setAvailableBgmFiles] = useState<string[]>([]);
  const [renderJob, setRenderJob] = useState<RenderJobState | null>(null);
  const [isStartingRender, setIsStartingRender] = useState<boolean>(false);

  const playerRef = useRef<PlayerRef>(null);
  const auditionAudioRef = useRef<HTMLAudioElement | null>(null);
  const { preset, mode, muted, setPreset, update, toggleMute } = useLetforge();
  const { toast } = useToast();

  // Markdown を構造化データ＋タイムラインへリアルタイム変換（同期済み音声の実測長を反映）
  const project = useMemo(
    () => parseCodemoMarkdown(markdown, { sceneOverrides, syncedAudioMap }),
    [markdown, sceneOverrides, syncedAudioMap],
  );

  // 全ナレーションセリフと同期済み件数を集計
  const dialogueStats = useMemo(() => {
    const allDialogues = project.scenes.flatMap((s) =>
      s.items.filter((it) => it.kind === 'dialogue'),
    );
    const syncedCount = allDialogues.filter((it) => it.isAudioSynced).length;
    const unsyncedItems = allDialogues.filter((it) => !it.isAudioSynced);
    return {
      total: allDialogues.length,
      syncedCount,
      unsyncedItems,
    };
  }, [project.scenes]);

  // VOICEVOX 話者一覧の取得
  const loadSpeakers = useCallback(
    async (targetUrl: string, silent = false) => {
      setIsLoadingSpeakers(true);
      try {
        const res = await fetch(
          `/api/voicevox/speakers?baseUrl=${encodeURIComponent(targetUrl)}`,
        );
        const data = (await res.json()) as {
          available: boolean;
          speakers: SpeakerItem[];
          error?: string;
        };
        setEngineAvailable(data.available);
        setEngineError(data.error ?? null);
        setSpeakers(data.speakers ?? []);
        if (data.speakers?.length > 0) {
          setSelectedSpeakerId((prev) => {
            if (data.speakers.some((s) => String(s.id) === prev)) return prev;
            const preferred = data.speakers.find(
              (s) => s.speakerName.includes('男声2') || s.label.includes('男声2'),
            );
            return String(preferred ? preferred.id : data.speakers[0].id);
          });
        }
        if (!silent) {
          if (data.available) {
            toast({
              variant: 'success',
              title: 'VOICEVOX Engineに接続しました',
              description: `${data.speakers.length} 件の話者スタイルを取得しました。`,
            });
          } else {
            toast({
              variant: 'warning',
              title: 'VOICEVOX Engineに接続できません',
              description: `${targetUrl} が起動しているか確認してください。`,
            });
          }
        }
      } catch (err) {
        setEngineAvailable(false);
        setEngineError(err instanceof Error ? err.message : '接続エラー');
      } finally {
        setIsLoadingSpeakers(false);
      }
    },
    [toast],
  );

  // 初回マウント時に話者一覧とBGMファイル一覧を静かにチェック
  useEffect(() => {
    void loadSpeakers(voicevoxUrl, true);
    fetch('/api/assets/bgm')
      .then((res) => res.json())
      .then((data: { files?: string[] }) => {
        if (Array.isArray(data.files)) {
          setAvailableBgmFiles(data.files);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // MP4 レンダリングジョブの進捗ポーリング
  useEffect(() => {
    if (!renderJob || (renderJob.status !== 'queued' && renderJob.status !== 'rendering')) {
      return;
    }

    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/render/${renderJob.id}`);
        if (!res.ok) return;
        const next = (await res.json()) as RenderJobState;
        setRenderJob(next);
        if (next.status === 'done') {
          toast({
            variant: 'success',
            title: 'MP4書き出しが完了しました',
            description: `out/${next.fileName} に保存されました。`,
          });
        } else if (next.status === 'error') {
          toast({
            variant: 'danger',
            title: 'MP4書き出しに失敗しました',
            description: next.error ?? 'レンダリングエラーが発生しました。',
          });
        }
      } catch {
        // ignore transient polling error
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [renderJob, toast]);

  // Shiki でコードブロックを非同期ハイライト（キャッシュ付き）
  const { codeTheme } = resolveTheme(project.config.style).panel;
  useEffect(() => {
    let cancelled = false;
    highlightProjectScenes(project.scenes, codeTheme).then((map) => {
      if (!cancelled) {
        setHighlightedCode(map);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [project.scenes, codeTheme]);

  // Player の再生フレームを購読してタイムラインUIと同期
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    const handleFrameUpdate = (e: { detail: { frame: number } }) => {
      setCurrentFrame(e.detail.frame);
    };

    player.addEventListener('frameupdate', handleFrameUpdate);
    return () => {
      player.removeEventListener('frameupdate', handleFrameUpdate);
    };
  }, []);

  const activeScene = useMemo(() => {
    return (
      project.scenes.find(
        (s) =>
          currentFrame >= s.startFrame &&
          currentFrame < s.startFrame + s.durationFrames,
      ) ?? project.scenes[0]
    );
  }, [project.scenes, currentFrame]);

  const resolvedBgmUrl = useMemo(() => {
    const bgmName = project.config.bgm?.trim();
    if (!bgmName) return undefined;
    if (!availableBgmFiles.includes(bgmName)) return undefined;
    return `/api/assets/bgm/${encodeURIComponent(bgmName)}`;
  }, [project.config.bgm, availableBgmFiles]);

  const inputProps = useMemo<CodemoVideoProps>(
    () => ({
      project,
      highlightedCode,
      bgmUrl: resolvedBgmUrl,
    }),
    [project, highlightedCode, resolvedBgmUrl],
  );

  const seekToFrame = (frame: number) => {
    playerRef.current?.seekTo(frame);
    setCurrentFrame(frame);
  };

  // 未同期のセリフだけをVOICEVOX APIへ送信（キャッシュ照合＋生成＋実測長同期）
  const handleSyncAudio = async () => {
    if (dialogueStats.total === 0) {
      toast({
        variant: 'neutral',
        title: '同期対象のセリフがありません',
      });
      return;
    }

    const targets =
      dialogueStats.unsyncedItems.length > 0
        ? dialogueStats.unsyncedItems
        : project.scenes.flatMap((s) =>
            s.items.filter((it) => it.kind === 'dialogue'),
          );

    // 同一 dialogueKey の重複を省いてAPIリクエストを最小化
    const uniqueByKey = new Map<
      string,
      { id: string; plainText: string; speaker: string; speed: number }
    >();
    for (const item of targets) {
      if (!item.dialogueKey) continue;
      if (!uniqueByKey.has(item.dialogueKey)) {
        uniqueByKey.set(item.dialogueKey, {
          id: item.dialogueKey,
          plainText: item.plainText,
          speaker: item.speaker,
          speed: item.speed,
        });
      }
    }

    setIsSyncingAudio(true);
    try {
      const res = await fetch('/api/voicevox/synthesize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: voicevoxUrl,
          items: Array.from(uniqueByKey.values()),
        }),
      });
      const data = (await res.json()) as {
        available?: boolean;
        cacheHits?: number;
        generatedCount?: number;
        results?: Array<SyncedAudioEntry & { id: string }>;
        error?: string;
      };

      if (!res.ok || !data.results) {
        setEngineAvailable(data.available ?? false);
        toast({
          variant: 'danger',
          title: '音声同期に失敗しました',
          description: data.error ?? 'VOICEVOX Engineの起動状態を確認してください。',
        });
        return;
      }

      setEngineAvailable(true);
      setEngineError(null);

      setSyncedAudioMap((prev) => {
        const next = { ...prev };
        for (const r of data.results!) {
          next[r.id] = {
            audioHash: r.audioHash,
            audioUrl: r.audioUrl,
            durationSec: r.durationSec,
            cached: r.cached,
            speakerId: r.speakerId,
            resolvedSpeakerLabel: r.resolvedSpeakerLabel,
          };
        }
        return next;
      });

      const cacheHits = data.cacheHits ?? 0;
      const generatedCount = data.generatedCount ?? 0;
      setLastSyncStats({ cacheHits, generatedCount });

      toast({
        variant: 'success',
        title: '音声とタイムラインを同期しました',
        description: `新規生成 ${generatedCount} 件 / キャッシュ再利用 ${cacheHits} 件（実測WAV長を反映）`,
      });
    } catch (err) {
      toast({
        variant: 'danger',
        title: '音声同期中に通信エラーが発生しました',
        description: err instanceof Error ? err.message : '不明なエラー',
      });
    } finally {
      setIsSyncingAudio(false);
    }
  };

  // 選択中の話者で試聴
  const handleAuditionSpeaker = async () => {
    const selected = speakers.find((s) => String(s.id) === selectedSpeakerId);
    if (!selected) {
      toast({
        variant: 'warning',
        title: '話者が選択されていません',
        description: '先にVOICEVOX Engineへ接続して話者一覧を取得してください。',
      });
      return;
    }

    setIsAuditioning(true);
    try {
      const res = await fetch('/api/voicevox/synthesize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: voicevoxUrl,
          items: [
            {
              id: 'audition',
              plainText: auditionText.trim() || 'テスト音声です。',
              speaker: selected.label,
              speakerId: selected.id,
              speed: project.config.default_speed,
            },
          ],
        }),
      });
      const data = (await res.json()) as {
        results?: Array<SyncedAudioEntry & { id: string }>;
        error?: string;
      };
      if (!res.ok || !data.results?.[0]) {
        toast({
          variant: 'danger',
          title: '試聴音声の生成に失敗しました',
          description: data.error,
        });
        return;
      }

      const audioUrl = data.results[0].audioUrl;
      if (auditionAudioRef.current) {
        auditionAudioRef.current.pause();
      }
      const audio = new Audio(audioUrl);
      auditionAudioRef.current = audio;
      await audio.play();
    } catch (err) {
      toast({
        variant: 'danger',
        title: '試聴再生に失敗しました',
        description: err instanceof Error ? err.message : '不明なエラー',
      });
    } finally {
      setIsAuditioning(false);
    }
  };

  // 選択中の話者をフロントマターの default_speaker に反映
  const handleApplyDefaultSpeaker = () => {
    const selected = speakers.find((s) => String(s.id) === selectedSpeakerId);
    if (!selected) return;

    setMarkdown((prev) => {
      if (/^default_speaker:\s*.+$/m.test(prev)) {
        return prev.replace(
          /^default_speaker:\s*.+$/m,
          `default_speaker: "${selected.label}"`,
        );
      }
      return prev;
    });

    toast({
      variant: 'success',
      title: 'デフォルト話者を更新しました',
      description: `default_speaker を "${selected.label}" に変更しました。`,
    });
  };

  // 選択中の話者の [SPEAKER: ...] タグをコピー
  const handleCopySpeakerTag = async () => {
    const selected = speakers.find((s) => String(s.id) === selectedSpeakerId);
    if (!selected) return;
    const tag = `[SPEAKER: ${selected.label}]`;
    try {
      await navigator.clipboard.writeText(tag);
      toast({
        variant: 'success',
        title: '話者タグをコピーしました',
        description: tag,
      });
    } catch {
      toast({ variant: 'danger', title: 'コピーに失敗しました' });
    }
  };

  const handleCopyDescription = async () => {
    try {
      await navigator.clipboard.writeText(project.youtubeDescription);
      toast({
        variant: 'success',
        title: 'YouTube概要欄をコピーしました',
        description: `チャプター ${project.chapters.length} 件・クレジット ${project.credits.length} 件を含むテキストをコピーしました。`,
      });
    } catch {
      toast({
        variant: 'danger',
        title: 'コピーに失敗しました',
        description: 'テキストエリアから手動でコピーしてください。',
      });
    }
  };

  const handleResetMarkdown = () => {
    setMarkdown(DEFAULT_MARKDOWN);
    setSceneOverrides({});
    seekToFrame(0);
    toast({
      variant: 'neutral',
      title: 'サンプルMarkdownに戻しました',
    });
  };

  const handleExportClick = async () => {
    if (renderJob && (renderJob.status === 'queued' || renderJob.status === 'rendering')) {
      toast({
        variant: 'warning',
        title: '現在MP4を書き出し中です',
        description: `${renderJob.stage} (${renderJob.progress}%)`,
      });
      return;
    }

    setIsStartingRender(true);
    try {
      const res = await fetch('/api/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: project.config.title,
          inputProps,
        }),
      });
      const data = (await res.json()) as RenderJobState & { error?: string };
      if (!res.ok) {
        toast({
          variant: 'danger',
          title: '書き出しの開始に失敗しました',
          description: data.error,
        });
        return;
      }
      setRenderJob(data);
      toast({
        variant: 'neutral',
        title: 'MP4レンダリングを開始しました',
        description:
          dialogueStats.unsyncedItems.length > 0
            ? `未同期セリフが ${dialogueStats.unsyncedItems.length} 件あります（仮尺で書き出し中）。`
            : `1080p / 30fps で out/${data.fileName} へ書き出します。`,
      });
    } catch (err) {
      toast({
        variant: 'danger',
        title: '書き出しAPIへの接続に失敗しました',
        description: err instanceof Error ? err.message : '不明なエラー',
      });
    } finally {
      setIsStartingRender(false);
    }
  };

  const updateSceneOverride = (
    sceneId: string,
    patch: Partial<SceneTimingOverride>,
  ) => {
    setSceneOverrides((prev) => ({
      ...prev,
      [sceneId]: {
        ...prev[sceneId],
        ...patch,
      },
    }));
  };

  const toggleColorMode = () => {
    update({ mode: mode === 'dark' ? 'light' : 'dark' });
  };

  const speakerSelectOptions: SelectOption[] = useMemo(
    () =>
      speakers.map((s) => ({
        value: String(s.id),
        label: `${s.label} (ID: ${s.id})`,
      })),
    [speakers],
  );

  const tabItems: TabItem[] = [
    {
      value: 'timeline',
      label: `タイムライン微調整 (${project.scenes.length}シーン)`,
      content: (
        <div>
          <div className={styles.playerMeta}>
            <span>
              各シーンをクリックしてプレビューをシーク。余白秒数や読み上げ速度を微調整できます。
            </span>
            <span className={styles.mono}>
              合計尺: {formatTimestamp(project.totalSec)} ({project.totalSec.toFixed(2)}s /{' '}
              {project.totalFrames}f @ {VIDEO_FPS}fps)
            </span>
          </div>
          <div className={styles.sceneStrip}>
            {project.scenes.map((scene) => {
              const isActive = activeScene?.id === scene.id;
              const dialogues = scene.items.filter((it) => it.kind === 'dialogue');
              const syncedInScene = dialogues.filter((it) => it.isAudioSynced).length;
              const firstDialogue = dialogues[0];
              const speedMul = sceneOverrides[scene.id]?.speedMultiplier ?? 1.0;

              return (
                <div
                  key={scene.id}
                  role="button"
                  tabIndex={0}
                  className={`${styles.sceneCard} ${isActive ? styles.sceneCardActive : ''}`}
                  onClick={() => seekToFrame(scene.startFrame)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      seekToFrame(scene.startFrame);
                    }
                  }}
                >
                  <div className={styles.sceneCardTop}>
                    <div className={styles.paneTitleGroup}>
                      <Badge
                        size="sm"
                        variant={LAYOUT_BADGE_VARIANT[scene.layout]}
                      >
                        {scene.layout}
                      </Badge>
                      <span className={styles.mono} style={{ fontSize: '0.75rem' }}>
                        {formatTimestamp(scene.startSec)}
                      </span>
                    </div>
                    <div className={styles.paneTitleGroup}>
                      {dialogues.length > 0 && (
                        <Badge
                          size="sm"
                          variant={
                            syncedInScene === dialogues.length ? 'success' : 'warning'
                          }
                          dot
                        >
                          {syncedInScene}/{dialogues.length}
                        </Badge>
                      )}
                      <Badge size="sm" variant="neutral" appearance="outline">
                        {scene.durationSec.toFixed(1)}s
                      </Badge>
                    </div>
                  </div>

                  <div className={styles.sceneHeading}>
                    #{scene.index + 1} {scene.chapterHeading ?? scene.activeChapter}
                  </div>

                  <div className={styles.scenePreviewText}>
                    {firstDialogue?.plainText ?? '（ナレーションなし）'}
                  </div>

                  <div
                    className={styles.sceneAdjustRow}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className={styles.sceneAdjustLabel}>
                      <span>末尾の余白（間）</span>
                      <span className={styles.mono}>
                        +{scene.extraPaddingSec.toFixed(1)}s
                      </span>
                    </div>
                    <Slider
                      aria-label={`シーン ${scene.index + 1} の末尾余白`}
                      min={0}
                      max={3}
                      step={0.1}
                      value={scene.extraPaddingSec}
                      onValueChange={(val) =>
                        updateSceneOverride(scene.id, { extraPaddingSec: val })
                      }
                    />

                    <div className={styles.sceneAdjustLabel} style={{ marginTop: 4 }}>
                      <span>速度倍率</span>
                      <span className={styles.mono}>×{speedMul.toFixed(2)}</span>
                    </div>
                    <Slider
                      aria-label={`シーン ${scene.index + 1} の読み上げ速度倍率`}
                      min={0.7}
                      max={1.5}
                      step={0.05}
                      value={speedMul}
                      onValueChange={(val) =>
                        updateSceneOverride(scene.id, { speedMultiplier: val })
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ),
    },
    {
      value: 'voicevox',
      label: `VOICEVOX 話者・試聴 (${speakers.length})`,
      content: (
        <div className={styles.voicevoxGrid}>
          <div className={styles.summaryBlock}>
            <div className={styles.summaryBlockTitle}>エンジン接続設定</div>
            <div className={styles.fieldGroup}>
              <div className={styles.fieldRow}>
                <input
                  type="url"
                  className={styles.textInput}
                  value={voicevoxUrl}
                  onChange={(e) => setVoicevoxUrl(e.target.value)}
                  placeholder="http://localhost:50021"
                  aria-label="VOICEVOX Engine URL"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  loading={isLoadingSpeakers}
                  onClick={() => void loadSpeakers(voicevoxUrl, false)}
                >
                  再接続
                </Button>
              </div>

              <div className={styles.fieldRow}>
                {ENGINE_PRESET_URLS.map((ep) => (
                  <Button
                    key={ep.url}
                    size="sm"
                    variant={voicevoxUrl === ep.url ? 'primary' : 'ghost'}
                    onClick={() => {
                      setVoicevoxUrl(ep.url);
                      void loadSpeakers(ep.url, false);
                    }}
                  >
                    {ep.label}
                  </Button>
                ))}
              </div>

              <div className={styles.fieldRow}>
                <Badge
                  size="sm"
                  variant={
                    engineAvailable === true
                      ? 'success'
                      : engineAvailable === false
                        ? 'danger'
                        : 'neutral'
                  }
                  dot
                >
                  {engineAvailable === true
                    ? `接続中（${speakers.length}スタイル）`
                    : engineAvailable === false
                      ? '未接続'
                      : '確認中...'}
                </Badge>
                {lastSyncStats && (
                  <Badge size="sm" variant="info" appearance="soft">
                    前回同期: 新規 {lastSyncStats.generatedCount} / キャッシュ{' '}
                    {lastSyncStats.cacheHits}
                  </Badge>
                )}
              </div>

              {engineError && (
                <div className={styles.helperText}>
                  ローカルで VOICEVOX Engine または VOICEVOX Nemo Engine
                  を起動してから「再接続」を押してください。
                </div>
              )}
            </div>
          </div>

          <div className={styles.summaryBlock}>
            <div className={styles.summaryBlockTitle}>話者選択・試聴・台本への反映</div>
            <div className={styles.fieldGroup}>
              <Select
                size="sm"
                aria-label="VOICEVOX話者選択"
                placeholder={
                  speakers.length > 0
                    ? '話者を選択...'
                    : 'エンジン接続後に話者一覧が表示されます'
                }
                disabled={speakers.length === 0}
                options={speakerSelectOptions}
                value={selectedSpeakerId}
                onValueChange={setSelectedSpeakerId}
              />

              <div className={styles.fieldRow}>
                <input
                  type="text"
                  className={styles.textInput}
                  value={auditionText}
                  onChange={(e) => setAuditionText(e.target.value)}
                  placeholder="試聴用テキストを入力..."
                  aria-label="試聴用テキスト"
                />
                <Button
                  size="sm"
                  variant="primary"
                  disabled={speakers.length === 0}
                  loading={isAuditioning}
                  onClick={() => void handleAuditionSpeaker()}
                >
                  試聴する
                </Button>
              </div>

              <div className={styles.fieldRow}>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={speakers.length === 0}
                  onClick={handleApplyDefaultSpeaker}
                >
                  default_speaker に設定
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={speakers.length === 0}
                  onClick={() => void handleCopySpeakerTag()}
                >
                  [SPEAKER] タグをコピー
                </Button>
              </div>
            </div>
          </div>
        </div>
      ),
    },
    {
      value: 'youtube',
      label: 'YouTube概要欄コピー',
      content: (
        <div className={styles.descriptionGrid}>
          <div>
            <div
              className={styles.paneTitleGroup}
              style={{ justifyContent: 'space-between', marginBottom: '0.5rem' }}
            >
              <span className={styles.paneTitle}>概要欄テキスト（自動生成）</span>
              <Button size="sm" variant="primary" onClick={handleCopyDescription}>
                ワンクリックコピー
              </Button>
            </div>
            <textarea
              className={styles.descriptionBox}
              readOnly
              value={project.youtubeDescription}
              aria-label="YouTube概要欄テキスト"
            />
          </div>

          <div className={styles.summaryList}>
            <div className={styles.summaryBlock}>
              <div className={styles.summaryBlockTitle}>検出されたチャプター</div>
              {project.chapters.length === 0 ? (
                <span style={{ fontSize: '0.8rem', color: 'var(--tl-text-muted)' }}>
                  `# 見出し` を追加すると自動でタイムスタンプが生成されます。
                </span>
              ) : (
                project.chapters.map((ch) => (
                  <div key={`${ch.sceneIndex}-${ch.title}`} className={styles.chapterRow}>
                    <button
                      type="button"
                      className={styles.chapterJumpBtn}
                      onClick={() =>
                        seekToFrame(project.scenes[ch.sceneIndex]?.startFrame ?? 0)
                      }
                    >
                      {ch.timestamp}
                    </button>
                    <span>{ch.title}</span>
                  </div>
                ))
              )}
            </div>

            <div className={styles.summaryBlock}>
              <div className={styles.summaryBlockTitle}>
                自動集計された音声クレジット
              </div>
              <div className={styles.badgeRow}>
                {project.credits.map((credit) => (
                  <Badge key={credit} variant="info" appearance="soft">
                    {credit}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        </div>
      ),
    },
    {
      value: 'config',
      label: 'プロジェクト設定',
      content: (
        <div className={styles.sceneStrip}>
          <div className={styles.summaryBlock}>
            <div className={styles.summaryBlockTitle}>動画タイトル</div>
            <div>{project.config.title}</div>
          </div>
          <div className={styles.summaryBlock}>
            <div className={styles.summaryBlockTitle}>デフォルト話者 / 速度</div>
            <div>
              {project.config.default_speaker} ({project.config.default_speed}x)
            </div>
          </div>
          <div className={styles.summaryBlock}>
            <div className={styles.summaryBlockTitle}>BGM / 音量（ダッキング対応）</div>
            <div>
              {project.config.bgm ?? '未設定'} (vol: {project.config.bgm_volume})
            </div>
            <div className={styles.helperText} style={{ marginTop: 6 }}>
              {resolvedBgmUrl
                ? '✅ public/assets/bgm/ で検出済み（ナレーション中は自動ダッキング）'
                : 'public/assets/bgm/ に同名ファイルを配置すると自動ループ再生されます。'}
            </div>
          </div>
          <div className={styles.summaryBlock}>
            <div className={styles.summaryBlockTitle}>エンディングクレジット</div>
            <div>
              {project.config.show_ending_credit ? '表示する（末尾3秒）' : '非表示'}
            </div>
          </div>
        </div>
      ),
    },
  ];

  const progressPct = Math.round(
    (currentFrame / Math.max(1, project.totalFrames - 1)) * 100,
  );

  const allSynced =
    dialogueStats.total > 0 && dialogueStats.syncedCount === dialogueStats.total;

  return (
    <div className={styles.shell}>
      {/* ヘッダー */}
      <header className={styles.header}>
        <div className={styles.brand}>
          <div className={styles.logoMark} aria-hidden="true">
            CS
          </div>
          <div className={styles.brandText}>
            <div className={styles.brandTitleRow}>
              <h1 className={styles.brandName}>CodemoStudio</h1>
              <Badge
                size="sm"
                variant={engineAvailable ? 'success' : 'neutral'}
                dot
              >
                {engineAvailable ? 'VOICEVOX Ready' : 'VOICEVOX Offline'}
              </Badge>
            </div>
            <span className={styles.brandSubtitle}>
              Markdownから1080p解説動画をリアルタイム生成
            </span>
          </div>
        </div>

        <div className={styles.headerControls}>
          <div className={styles.presetSelect}>
            <Select
              size="sm"
              aria-label="Letforgeテーマプリセット"
              options={PRESET_OPTIONS}
              value={preset}
              onValueChange={(val) =>
                setPreset(val as (typeof PRESET_NAMES)[number])
              }
            />
          </div>
          <Button size="sm" variant="secondary" onClick={toggleColorMode}>
            {mode === 'dark' ? 'Light' : 'Dark'}
          </Button>
          <Button size="sm" variant="ghost" onClick={toggleMute}>
            {muted ? 'UI音: OFF' : 'UI音: ON'}
          </Button>
          <Divider orientation="vertical" />
          <Button
            size="sm"
            variant={allSynced ? 'secondary' : 'primary'}
            loading={isSyncingAudio}
            onClick={() => void handleSyncAudio()}
          >
            {allSynced
              ? `音声同期済み (${dialogueStats.syncedCount}/${dialogueStats.total})`
              : `音声同期 (${dialogueStats.unsyncedItems.length}件)`}
          </Button>
          <Button
            size="sm"
            variant="primary"
            loading={
              isStartingRender ||
              renderJob?.status === 'queued' ||
              renderJob?.status === 'rendering'
            }
            onClick={() => void handleExportClick()}
          >
            {renderJob?.status === 'rendering'
              ? `書き出し中 (${renderJob.progress}%)`
              : 'MP4書き出し'}
          </Button>
        </div>
      </header>

      {/* MP4書き出し進捗・完了バナー */}
      {renderJob && (
        <div className={styles.renderBanner} role="status" aria-live="polite">
          <div className={styles.renderInfo}>
            <Badge
              size="sm"
              variant={
                renderJob.status === 'done'
                  ? 'success'
                  : renderJob.status === 'error'
                    ? 'danger'
                    : 'info'
              }
              dot
            >
              {renderJob.status === 'done'
                ? '書き出し完了'
                : renderJob.status === 'error'
                  ? 'エラー'
                  : 'レンダリング中'}
            </Badge>
            <span>{renderJob.stage}</span>
            <span className={styles.mono} style={{ color: 'var(--tl-text-muted)' }}>
              out/{renderJob.fileName}
            </span>
          </div>

          <div className={styles.renderProgressWrap}>
            {renderJob.status === 'done' && renderJob.downloadUrl ? (
              <a
                className={styles.downloadLink}
                href={renderJob.downloadUrl}
                download={renderJob.fileName}
              >
                MP4をダウンロード
              </a>
            ) : renderJob.status === 'error' ? (
              <span className={styles.helperText}>{renderJob.error}</span>
            ) : (
              <>
                <div style={{ width: 160 }}>
                  <ProgressBar value={renderJob.progress} max={100} size="sm" />
                </div>
                <span className={styles.mono} style={{ fontSize: '0.78rem' }}>
                  {renderJob.progress}%
                </span>
              </>
            )}
            {(renderJob.status === 'done' || renderJob.status === 'error') && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setRenderJob(null)}
              >
                閉じる
              </Button>
            )}
          </div>
        </div>
      )}

      {/* メイン領域：左 Markdownエディタ / 右 Remotion Player */}
      <main className={styles.workspace}>
        <section className={styles.pane} aria-label="Markdownエディタ">
          <div className={styles.paneHeader}>
            <div className={styles.paneTitleGroup}>
              <span className={styles.paneTitle}>Markdown 台本</span>
              <Badge size="sm" variant="neutral">
                {project.scenes.length} シーン
              </Badge>
            </div>
            <div className={styles.paneActions}>
              <Button size="sm" variant="ghost" onClick={handleResetMarkdown}>
                サンプルに戻す
              </Button>
            </div>
          </div>
          <textarea
            className={styles.editor}
            value={markdown}
            onChange={(e) => setMarkdown(e.target.value)}
            spellCheck={false}
            aria-label="動画台本Markdown"
          />
        </section>

        <section className={styles.pane} aria-label="リアルタイムプレビュー">
          <div className={styles.paneHeader}>
            <div className={styles.paneTitleGroup}>
              <span className={styles.paneTitle}>Remotion プレビュー</span>
              <Badge size="sm" variant="info">
                1920×1080 / 30fps
              </Badge>
              {allSynced ? (
                <Badge size="sm" variant="success" appearance="soft">
                  WAV実測長同期済み
                </Badge>
              ) : dialogueStats.syncedCount > 0 ? (
                <Badge size="sm" variant="warning" appearance="soft">
                  一部同期 ({dialogueStats.syncedCount}/{dialogueStats.total})
                </Badge>
              ) : (
                <Badge size="sm" variant="warning" appearance="soft">
                  仮尺（文字数推定）
                </Badge>
              )}
            </div>
            <span
              className={styles.mono}
              style={{ fontSize: '0.78rem', color: 'var(--tl-text-muted)' }}
            >
              {formatTimestamp(currentFrame / VIDEO_FPS)} /{' '}
              {formatTimestamp(project.totalSec)}
            </span>
          </div>

          <div className={styles.playerStage}>
            <div className={styles.playerFrame}>
              <Player
                ref={playerRef}
                component={CodemoVideo}
                inputProps={inputProps}
                durationInFrames={project.totalFrames}
                fps={VIDEO_FPS}
                compositionWidth={VIDEO_WIDTH}
                compositionHeight={VIDEO_HEIGHT}
                style={{ width: '100%', height: '100%' }}
                controls
                loop
              />
            </div>

            <div className={styles.playerMeta}>
              <span>
                現在のシーン:{' '}
                <strong>
                  #{activeScene ? activeScene.index + 1 : 1}{' '}
                  {activeScene?.activeChapter ?? ''}
                </strong>
              </span>
              <div style={{ width: 180 }}>
                <ProgressBar value={progressPct} max={100} size="sm" />
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* 下部ペイン：タイムライン微調整・VOICEVOX話者・YouTube概要欄 */}
      <section className={styles.bottomDeck} aria-label="タイムラインと音声設定">
        <div className={styles.deckCard}>
          <Tabs
            label="タイムライン・音声・書き出し情報"
            items={tabItems}
            defaultValue="timeline"
          />
        </div>
      </section>
    </div>
  );
}
