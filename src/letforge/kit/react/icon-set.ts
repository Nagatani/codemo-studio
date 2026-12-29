/** 部品に自動で入るアイコン。 */
import { AlertTriangleIcon, CheckCircleIcon, InfoIcon, XCircleIcon } from '../../icons/switchable';
import type { IconSet } from './Icon';

export const iconSet: IconSet = {
  info: InfoIcon,
  success: CheckCircleIcon,
  warning: AlertTriangleIcon,
  danger: XCircleIcon,
};
