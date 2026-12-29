/** Trellislet の部品が内側で使うアイコン（×、矢印、チェックなど）。描き方ごとのセット。 */
import { cyberpunkIcons } from '../../components/icon-sets/cyberpunk';
import { modernIcons } from '../../components/icon-sets/modern';
import { organicIcons } from '../../components/icon-sets/organic';
import { retroIcons } from '../../components/icon-sets/retro';
import { showaIcons } from '../../components/icon-sets/showa';
import { waIcons } from '../../components/icon-sets/wa';
import type { IconSet } from '../../components/IconSetProvider';
import type { IconVariant } from '../core/presets';

export const uiIcons: Partial<Record<IconVariant, IconSet>> = {
  modern: modernIcons,
  organic: organicIcons,
  retro: retroIcons,
  cyberpunk: cyberpunkIcons,
  wa: waIcons,
  showa: showaIcons,
};
