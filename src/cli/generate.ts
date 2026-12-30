#!/usr/bin/env node
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parseCodemoMarkdown } from '../lib/parser.ts';
import { listBgmFiles } from '../lib/seSynth.ts';
import { highlightProjectScenes } from '../lib/shiki.ts';
import { resolveTheme } from '../lib/style.ts';
import type { SyncedAudioEntry } from '../lib/types.ts';
import {
  DEFAULT_VOICEVOX_URL,
  fetchVoicevoxSpeakers,
  resolveSpeakerOption,
  synthesizeWithCache,
} from '../lib/voicevox.ts';
import { handleApiRequest } from '../server/api.ts';
import { OUT_DIR, RENDER_CACHE_DIR } from '../server/render.ts';

const EXIT_OK = 0;
const EXIT_INPUT_ERROR = 1;
const EXIT_PARSE_ERROR = 2;
const EXIT_VOICE_ERROR = 3;
const EXIT_RENDER_ERROR = 4;

const HELP_TEXT = `CodemoStudio Headless CLI - Generate 1080p coding tutorial videos from Markdown

Usage:
  npm run generate -- [options]
  node src/cli/generate.ts [options]

Input (specify one):
  -i, --input <path>          Path to Markdown file, or "-" to read from stdin
  -u, --url <http(s)://...>   Fetch Markdown text from an HTTP/HTTPS URL
  -H, --header <Key: Value>   HTTP header for --url (repeatable)

Output:
  -o, --output <path>         Output MP4 file path (default: out/<title>-<timestamp>.mp4)
      --description-out <path> Write YouTube description text (default: <output>.description.txt)
      --no-description        Do not write YouTube description text file
      --meta-out <path>       Write machine-readable metadata JSON to path
      --json                  Print final summary as JSON to stdout (logs go to stderr)

Audio & Rendering:
      --voicevox-url <url>    VOICEVOX / Nemo URL (default: VOICEVOX_URL or http://localhost:50121)
      --skip-voice            Skip VOICEVOX synthesis and use estimated text durations
      --style <path>          Shared settings file ("key: value" lines, same keys as frontmatter;
                              frontmatter takes precedence)
      --bgm <filename>        Override frontmatter bgm file (resolved from public/assets/bgm/)
      --dry-run               Parse, validate, and optionally sync voice without rendering MP4

Other:
  -h, --help                  Show this help message
`;

function sanitizeFileName(title: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 48)
    .replace(/^_+|_+$/g, '');
  return cleaned || 'codemo-video';
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function loadMarkdownSource(options: {
  input?: string;
  url?: string;
  headers: string[];
}): Promise<string> {
  if (options.input && options.url) {
    throw new Error('Specify either --input or --url, not both.');
  }
  if (!options.input && !options.url) {
    throw new Error('Missing input source. Provide --input <path|-> or --url <http(s)://...>.');
  }

  if (options.input) {
    if (options.input === '-') {
      return readStdin();
    }
    return fs.readFile(path.resolve(options.input), 'utf8');
  }

  const parsedUrl = new URL(options.url!);
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error(`Unsupported URL protocol: ${parsedUrl.protocol}`);
  }

  const headerMap: Record<string, string> = {};
  for (const h of options.headers) {
    const idx = h.indexOf(':');
    if (idx === -1) continue;
    const key = h.slice(0, idx).trim();
    const val = h.slice(idx + 1).trim();
    if (key) headerMap[key] = val;
  }

  const res = await fetch(parsedUrl.toString(), {
    method: 'GET',
    headers: headerMap,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${parsedUrl.toString()} (HTTP ${res.status})`);
  }
  return res.text();
}

async function startEphemeralAssetServer(): Promise<{
  server: http.Server;
  origin: string;
}> {
  const server = http.createServer((req, res) => {
    handleApiRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : 'Internal Server Error',
          }),
        );
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address() as AddressInfo;
  return { server, origin: `http://127.0.0.1:${addr.port}` };
}

async function runRemotionRender(params: {
  outputPath: string;
  propsPath: string;
  log: (msg: string) => void;
}): Promise<void> {
  const localRemotionBin = path.join(
    process.cwd(),
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'remotion.cmd' : 'remotion',
  );

  let command = localRemotionBin;
  let args = [
    'render',
    'src/remotion/index.ts',
    'CodemoVideo',
    params.outputPath,
    '--props',
    params.propsPath,
    '--codec',
    'h264',
    '--overwrite',
  ];

  try {
    await fs.access(localRemotionBin);
  } catch {
    command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    args = ['--yes', '@remotion/cli', ...args];
  }

  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const tail: string[] = [];
    const onData = (buf: Buffer) => {
      const text = buf.toString('utf8');
      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        tail.push(trimmed);
        if (tail.length > 20) tail.shift();
        if (/Rendered\s+\d+\/\d+|bundl|stitch|encod/i.test(trimmed)) {
          params.log(`[render] ${trimmed}`);
        }
      }
    };

    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            tail.slice(-5).join('\n') ||
              `Remotion render exited with code ${code}`,
          ),
        );
      }
    });
  });
}

async function main(): Promise<void> {
  let values: {
    input?: string;
    url?: string;
    header?: string[];
    output?: string;
    'description-out'?: string;
    'no-description'?: boolean;
    'meta-out'?: string;
    json?: boolean;
    'voicevox-url'?: string;
    'skip-voice'?: boolean;
    bgm?: string;
    style?: string;
    'dry-run'?: boolean;
    help?: boolean;
  };

  try {
    const parsed = parseArgs({
      options: {
        input: { type: 'string', short: 'i' },
        url: { type: 'string', short: 'u' },
        header: { type: 'string', short: 'H', multiple: true },
        output: { type: 'string', short: 'o' },
        'description-out': { type: 'string' },
        'no-description': { type: 'boolean', default: false },
        'meta-out': { type: 'string' },
        json: { type: 'boolean', default: false },
        'voicevox-url': { type: 'string' },
        'skip-voice': { type: 'boolean', default: false },
        bgm: { type: 'string' },
        style: { type: 'string' },
        'dry-run': { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
      strict: true,
    });
    values = parsed.values;
  } catch (err) {
    console.error(
      `Argument error: ${err instanceof Error ? err.message : String(err)}`,
    );
    console.error('Run with --help for usage.');
    process.exit(EXIT_INPUT_ERROR);
  }

  if (values.help) {
    console.log(HELP_TEXT);
    process.exit(EXIT_OK);
  }

  const jsonMode = Boolean(values.json);
  const log = (msg: string) => {
    if (jsonMode) {
      console.error(msg);
    } else {
      console.log(msg);
    }
  };

  // 1. Load Markdown source
  let markdown: string;
  let defaults = '';
  try {
    if (values.style) defaults = await fs.readFile(values.style, 'utf8');
    markdown = await loadMarkdownSource({
      input: values.input,
      url: values.url,
      headers: values.header ?? [],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (jsonMode) {
      console.log(JSON.stringify({ ok: false, stage: 'input', error: message }));
    } else {
      console.error(`Input error: ${message}`);
    }
    process.exit(EXIT_INPUT_ERROR);
  }

  // 2. Initial parse
  let project = parseCodemoMarkdown(markdown, { defaults });
  for (const warning of project.warnings) console.error(`[style] ${warning}`);
  if (project.scenes.length === 0) {
    const message = 'No scenes found in the provided Markdown.';
    if (jsonMode) {
      console.log(JSON.stringify({ ok: false, stage: 'parse', error: message }));
    } else {
      console.error(`Parse error: ${message}`);
    }
    process.exit(EXIT_PARSE_ERROR);
  }

  // 3. VOICEVOX synthesis (with cache) unless --skip-voice
  const voicevoxUrl = values['voicevox-url'] || DEFAULT_VOICEVOX_URL;
  const syncedAudioMap: Record<string, SyncedAudioEntry> = {};
  let cacheHits = 0;
  let generatedCount = 0;

  if (!values['skip-voice']) {
    const dialogueItems = project.scenes.flatMap((s) =>
      s.items.filter((it) => it.kind === 'dialogue'),
    );

    if (dialogueItems.length > 0) {
      log(
        `[voice] Connecting to VOICEVOX at ${voicevoxUrl} (${dialogueItems.length} lines)...`,
      );
      try {
        const speakers = await fetchVoicevoxSpeakers(voicevoxUrl);
        if (speakers.length === 0) {
          throw new Error('VOICEVOX returned an empty speaker list.');
        }

        for (const item of dialogueItems) {
          if (!item.dialogueKey || syncedAudioMap[item.dialogueKey]) continue;
          const resolved = resolveSpeakerOption(item.speaker, speakers);
          if (!resolved) {
            throw new Error(`Could not resolve speaker "${item.speaker}".`);
          }
          const synth = await synthesizeWithCache({
            plainText: item.plainText,
            speakerId: resolved.id,
            resolvedSpeakerLabel: resolved.label,
            speed: item.speed,
            baseUrl: voicevoxUrl,
          });
          if (synth.cached) cacheHits++;
          else generatedCount++;
          syncedAudioMap[item.dialogueKey] = synth;
        }

        // Re-parse with exact WAV durations
        project = parseCodemoMarkdown(markdown, { syncedAudioMap, defaults });
        log(
          `[voice] Synced: generated=${generatedCount}, cached=${cacheHits}, totalSec=${project.totalSec.toFixed(2)}s`,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (jsonMode) {
          console.log(
            JSON.stringify({
              ok: false,
              stage: 'voice',
              voicevoxUrl,
              error: message,
            }),
          );
        } else {
          console.error(`VOICEVOX error (${voicevoxUrl}): ${message}`);
          console.error(
            'Tip: Start VOICEVOX Nemo with `docker compose up -d`, or pass --skip-voice.',
          );
        }
        process.exit(EXIT_VOICE_ERROR);
      }
    }
  } else {
    log('[voice] Skipped (--skip-voice). Using estimated durations.');
  }

  // 4. Shiki syntax highlighting & BGM resolution
  const highlightedCode = await highlightProjectScenes(
    project.scenes,
    resolveTheme(project.config.style).panel.codeTheme,
  );
  const bgmFiles = await listBgmFiles();
  const bgmName = (values.bgm ?? project.config.bgm)?.trim();
  const bgmUrl =
    bgmName && bgmFiles.includes(bgmName)
      ? `/api/assets/bgm/${encodeURIComponent(bgmName)}`
      : undefined;

  if (bgmName && !bgmUrl) {
    log(
      `[bgm] Warning: "${bgmName}" not found in public/assets/bgm/. Rendering without BGM.`,
    );
  }

  // 5. Resolve output paths
  const timestamp = new Date()
    .toISOString()
    .replace(/[-:T]/g, '')
    .slice(0, 14);
  const defaultFileName = `${sanitizeFileName(project.config.title)}-${timestamp}.mp4`;
  const outputPath = values.output
    ? path.resolve(values.output)
    : path.join(OUT_DIR, defaultFileName);

  const descriptionPath = values['no-description']
    ? undefined
    : values['description-out']
      ? path.resolve(values['description-out'])
      : `${outputPath.replace(/\.mp4$/i, '')}.description.txt`;

  // 6. Dry-run exit
  if (values['dry-run']) {
    const drySummary = {
      ok: true,
      dryRun: true,
      title: project.config.title,
      scenes: project.scenes.length,
      totalSec: project.totalSec,
      totalFrames: project.totalFrames,
      chapters: project.chapters,
      credits: project.credits,
      bgmResolved: Boolean(bgmUrl),
      voice: {
        skipped: Boolean(values['skip-voice']),
        cacheHits,
        generatedCount,
      },
      plannedOutputPath: outputPath,
      plannedDescriptionPath: descriptionPath,
      youtubeDescription: project.youtubeDescription,
    };

    if (values['meta-out']) {
      const metaPath = path.resolve(values['meta-out']);
      await fs.mkdir(path.dirname(metaPath), { recursive: true });
      await fs.writeFile(metaPath, JSON.stringify(drySummary, null, 2), 'utf8');
    }

    if (jsonMode) {
      console.log(JSON.stringify(drySummary, null, 2));
    } else {
      console.log(
        `[dry-run] Validated "${project.config.title}": ${project.scenes.length} scenes, ${project.totalSec.toFixed(2)}s (${project.totalFrames} frames)`,
      );
      console.log(`[dry-run] Chapters: ${project.chapters.length}, Credits: ${project.credits.join(' / ')}`);
      console.log(`[dry-run] Planned MP4: ${outputPath}`);
    }
    process.exit(EXIT_OK);
  }

  // 7. Render MP4 via Remotion CLI + ephemeral local asset server
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.mkdir(RENDER_CACHE_DIR, { recursive: true });

  const jobId = crypto.randomBytes(6).toString('hex');
  const propsPath = path.join(RENDER_CACHE_DIR, `cli-props-${jobId}.json`);
  const { server, origin } = await startEphemeralAssetServer();

  try {
    const inputProps = {
      project,
      highlightedCode,
      bgmUrl,
      assetBaseUrl: origin,
    };
    await fs.writeFile(propsPath, JSON.stringify(inputProps), 'utf8');

    log(`[render] Starting 1080p/30fps MP4 render -> ${outputPath}`);
    await runRemotionRender({ outputPath, propsPath, log });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (jsonMode) {
      console.log(
        JSON.stringify({ ok: false, stage: 'render', error: message }),
      );
    } else {
      console.error(`Render error: ${message}`);
    }
    process.exit(EXIT_RENDER_ERROR);
  } finally {
    await fs.unlink(propsPath).catch(() => {});
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // 8. Write description & metadata files
  if (descriptionPath) {
    await fs.mkdir(path.dirname(descriptionPath), { recursive: true });
    await fs.writeFile(descriptionPath, `${project.youtubeDescription}\n`, 'utf8');
  }

  const summary = {
    ok: true,
    dryRun: false,
    title: project.config.title,
    scenes: project.scenes.length,
    totalSec: project.totalSec,
    totalFrames: project.totalFrames,
    chapters: project.chapters,
    credits: project.credits,
    bgmResolved: Boolean(bgmUrl),
    voice: {
      skipped: Boolean(values['skip-voice']),
      cacheHits,
      generatedCount,
    },
    outputPath,
    descriptionPath,
    youtubeDescription: project.youtubeDescription,
  };

  if (values['meta-out']) {
    const metaPath = path.resolve(values['meta-out']);
    await fs.mkdir(path.dirname(metaPath), { recursive: true });
    await fs.writeFile(metaPath, JSON.stringify(summary, null, 2), 'utf8');
  }

  if (jsonMode) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`Done! MP4 saved to: ${outputPath}`);
    if (descriptionPath) {
      console.log(`YouTube description saved to: ${descriptionPath}`);
    }
  }
}

void main();
