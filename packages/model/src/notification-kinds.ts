/** Each kind can be switched off on its own. */
export const notificationKinds = [
  'mention',
  'reply',
  'assigned',
  'invited',
  'access_requested',
  'access_answered',
  'board_unused',
  'reported',
] as const;
export type NotificationKind = (typeof notificationKinds)[number];

/** Whoever would lose something is always told. */
export const optionalNotificationKinds = notificationKinds.filter(
  (kind) => kind !== 'board_unused',
);
