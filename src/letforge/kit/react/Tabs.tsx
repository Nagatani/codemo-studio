import { Tabs as BaseTabs, type TabsProps as BaseTabsProps } from '../../components/Tabs';
import type { SoundSetting } from '../core/events';
import { useSound } from './context';

export type { TabItem } from '../../components/Tabs';

export interface TabsProps extends BaseTabsProps {
  /** 切り替えたときの音。`false` で無音。 */
  sound?: SoundSetting;
}

export function Tabs({ sound, onValueChange, ...rest }: TabsProps) {
  const { emit } = useSound();
  return (
    <BaseTabs
      {...rest}
      onValueChange={(value) => {
        emit('tab.change', sound);
        onValueChange?.(value);
      }}
    />
  );
}
