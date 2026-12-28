import type { ServerMessage } from '@zukumi/model';
import type { HiddenWriting } from '../rounds/hidden-writing';
import type { SessionEvents } from './session-contract';

const announced = [
  'changed',
  'workshop',
  'own_hidden_notes',
  'round_progress',
  'summoned',
  'moderation_requested',
  'vote_progress',
  'threads',
  'notified',
] as const satisfies readonly ServerMessage['type'][];

/** What the server tells about everything around the board. Its objects stay as they are. */
export type Announcement = Extract<ServerMessage, { type: (typeof announced)[number] }>;

export function isAnnouncement(message: ServerMessage): message is Announcement {
  return announced.some((type) => type === message.type);
}

export function announce(
  message: Announcement,
  events: SessionEvents,
  hiding: () => HiddenWriting,
): void {
  switch (message.type) {
    case 'changed':
      announceChange(message.area, events);
      break;
    case 'workshop':
      hiding().setRound(message.state.round);
      events.workshopMessage(message);
      break;
    case 'own_hidden_notes':
      void hiding().receiveOwn(message);
      events.workshopMessage(message);
      break;
    case 'round_progress':
    case 'summoned':
    case 'moderation_requested':
    case 'vote_progress':
      events.workshopMessage(message);
      break;
    case 'threads':
    case 'notified':
      events.talkMessage(message);
      break;
  }
}

type ChangedArea = Extract<ServerMessage, { type: 'changed' }>['area'];

function announceChange(area: ChangedArea, events: SessionEvents): void {
  switch (area) {
    case 'board':
      events.boardChanged();
      break;
    case 'own_votes':
      events.workshopMessage({ type: 'own_votes_changed' });
      break;
    case 'reactions':
      events.workshopMessage({ type: 'reactions_changed' });
      break;
    case 'reports':
      events.workshopMessage({ type: 'reports_changed' });
      break;
    case 'withheld':
      events.workshopMessage({ type: 'withheld_changed' });
      break;
  }
}
