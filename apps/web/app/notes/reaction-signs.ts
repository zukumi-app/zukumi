import type { ReactionEmoji } from '@zukumi/model/service';

export const reactionSigns: Readonly<Record<ReactionEmoji, string>> = {
  thumbs_up: '👍',
  heart: '❤️',
  celebrate: '🎉',
  laugh: '😂',
  idea: '💡',
  question: '❓',
};
