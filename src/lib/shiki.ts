import { codeToTokens, type BundledLanguage, type BundledTheme } from 'shiki';
import type { HighlightedCodeMap, HighlightedLine, ParsedScene } from './types.ts';

const SUPPORTED_LANGS = new Set<string>([
  'python',
  'py',
  'javascript',
  'js',
  'typescript',
  'ts',
  'tsx',
  'jsx',
  'html',
  'css',
  'json',
  'bash',
  'sh',
  'sql',
  'go',
  'rust',
  'java',
  'c',
  'cpp',
  'ruby',
  'php',
  'yaml',
  'markdown',
]);

const tokenCache = new Map<string, HighlightedLine[]>();

function normalizeLang(lang: string): BundledLanguage | 'text' {
  const lower = lang.toLowerCase();
  if (lower === 'py') return 'python';
  if (lower === 'js') return 'javascript';
  if (lower === 'ts') return 'typescript';
  if (SUPPORTED_LANGS.has(lower)) return lower as BundledLanguage;
  return 'text';
}

function fallbackLines(code: string): HighlightedLine[] {
  return code.split('\n').map((line, idx) => ({
    lineNumber: idx + 1,
    tokens: [{ content: line }],
  }));
}

/**
 * 単一コードブロックを Shiki でトークン化する（キャッシュ付き）
 */
export async function highlightCodeBlock(
  code: string,
  lang: string,
  theme = 'github-dark-default',
): Promise<HighlightedLine[]> {
  const normalizedLang = normalizeLang(lang);
  const cacheKey = `${theme}::${normalizedLang}::${code}`;
  const cached = tokenCache.get(cacheKey);
  if (cached) return cached;

  if (normalizedLang === 'text') {
    const lines = fallbackLines(code);
    tokenCache.set(cacheKey, lines);
    return lines;
  }

  try {
    const { tokens } = await codeToTokens(code, {
      lang: normalizedLang,
      theme: theme as BundledTheme,
    });

    const lines: HighlightedLine[] = tokens.map((lineTokens, idx) => ({
      lineNumber: idx + 1,
      tokens: lineTokens.map((t) => ({
        content: t.content,
        color: t.color,
        fontStyle: t.fontStyle,
      })),
    }));

    tokenCache.set(cacheKey, lines);
    return lines;
  } catch {
    return fallbackLines(code);
  }
}

/**
 * 全シーンのコードブロックをまとめてハイライトする
 */
export async function highlightProjectScenes(
  scenes: ParsedScene[],
  theme?: string,
): Promise<HighlightedCodeMap> {
  const entries = await Promise.all(
    scenes.map(async (scene): Promise<[string, HighlightedLine[]] | null> => {
      if (!scene.codeBlock) return null;
      const lines = await highlightCodeBlock(
        scene.codeBlock.code,
        scene.codeBlock.lang,
        theme,
      );
      return [scene.id, lines];
    }),
  );

  const map: HighlightedCodeMap = {};
  for (const entry of entries) {
    if (entry) {
      map[entry[0]] = entry[1];
    }
  }
  return map;
}
