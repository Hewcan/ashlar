import type { CleanupItem } from '@ashlar/shared';
import { t } from './i18n.ts';

export const cleanupActionText = ({ action }: CleanupItem) => t.branches.actions[action];

export const cleanupReasonText = ({ reason }: CleanupItem) => t.branches.reasons[reason];
