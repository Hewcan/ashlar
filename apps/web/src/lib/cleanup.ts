import type { CleanupItem } from '@ashlar/shared';

export const ACTION_LABELS: Record<CleanupItem['action'], string> = {
  delete: 'Borrar',
  verify: 'Comprobar antes',
  report_only: 'No borrar',
};

export const REASON_LABELS: Record<CleanupItem['reason'], string> = {
  merged: 'La rama está fusionada.',
  unknown_merge: 'No se sabe si está fusionada.',
  unmerged: 'No está fusionada: se perderían commits.',
  unmerged_allowed: 'No está fusionada, pero el tablero permite borrarla.',
  default_branch: 'Es la rama por defecto.',
  invalid_branch: 'El nombre de la rama no es válido.',
  in_use: 'La usa otra tarea sin terminar.',
};
