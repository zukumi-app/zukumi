import type { Intent } from '@zukumi/engine';
import type { DeskListener } from './desk';

type Told = Exclude<Intent, { type: 'commit' | 'presence' }>;
type AboutPlaces = 'comment' | 'menu' | 'nothing_beyond' | 'offer_target';
type AboutObjects = 'choose_assignee' | 'take_assignee' | 'give' | 'pick' | 'duplicate' | 'pin';

/** Hands on what the canvas leaves to the page. */
export function tellListener(listener: DeskListener, intent: Told): void {
  if (intent.type === 'write') listener.write(intent);
  else if (intent.type === 'stop_writing') listener.stopWriting();
  else if (intent.type === 'check') listener.check(intent);
  else if (isAboutPlace(intent)) tellAboutPlaces(listener, intent);
  else tellAboutObjects(listener, intent);
}

function isAboutPlace(intent: Told): intent is Extract<Intent, { type: AboutPlaces }> {
  return ['comment', 'menu', 'nothing_beyond', 'offer_target'].includes(intent.type);
}

function tellAboutPlaces(
  listener: DeskListener,
  intent: Extract<Intent, { type: AboutPlaces }>,
): void {
  switch (intent.type) {
    case 'menu':
      listener.menu(intent);
      break;
    case 'offer_target':
      listener.offerTarget(intent);
      break;
    case 'nothing_beyond':
      listener.nothingBeyond(intent.axis);
      break;
    case 'comment': {
      const { object, at } = intent;
      listener.comment(object === null ? { type: 'point', at } : { type: 'object', object });
      break;
    }
  }
}

function tellAboutObjects(
  listener: DeskListener,
  intent: Extract<Intent, { type: AboutObjects }>,
): void {
  switch (intent.type) {
    case 'pin':
      listener.pin(intent.pin);
      break;
    case 'choose_assignee':
      listener.chooseAssignee(intent);
      break;
    case 'take_assignee':
      listener.takeAssignee(intent);
      break;
    case 'give':
      listener.give(intent.person, intent.object);
      break;
    case 'pick':
      listener.pick(intent.object);
      break;
    case 'duplicate':
      listener.duplicate(intent.objects, intent.by);
      break;
  }
}
