import type { DocumentView } from '@zukumi/model';
import type { StoredImage } from '@zukumi/model/service';
import { imageCreation, imageReplacement, waitingImage } from './image-operations';
import type { PictureUpload, PlacedPicture } from './picture-uploads';
import type { PictureTarget, WaitingPicture } from './waiting-picture';
import type { PictureDesk } from './picture-desk';

interface Arrival {
  readonly stored: StoredImage;
  /** Objects the server has refused before. */
  readonly refused: readonly PictureTarget[];
}

/** Everybody sees the picture from now on. `null` if there is no board to put it on. */
export function placePicture(
  desk: PictureDesk,
  { media, target }: WaitingPicture,
  { stored, refused }: Arrival,
): PlacedPicture | null {
  const { session } = desk;
  if (session === null) return null;
  // An earlier visit has put it there, only the answer is missing.
  if (refused.length === 0 && session.isWaitingFor(media)) return { isKept: session.stored };
  const { view } = session;
  const kept = [session.stored];
  for (const goal of refused.length === 0 ? [target] : refused) {
    if (reached(goal, desk, { stored, view })) kept.push(session.stored);
  }
  return { isKept: Promise.all(kept).then((all) => all.every(Boolean)) };
}

/** False if the board no longer has a use for the picture there. */
function reached(
  goal: PictureTarget,
  desk: PictureDesk,
  { stored, view }: { readonly stored: StoredImage; readonly view: DocumentView },
): boolean {
  const object = view.get(goal.object);
  if (goal.type === 'new') {
    if (object !== undefined) return false;
    const creation = imageCreation(goal, stored, view);
    const isIdle = desk.engineState?.selection.length === 0;
    desk.perform([creation], isIdle ? [goal.object] : undefined, [], goal.unnamedBy);
    return true;
  }
  if (object?.kind !== 'image') return false;
  // An earlier visit has replaced it already, and it may have been cropped or described since.
  if (object.props.media === stored.id) return false;
  desk.perform([imageReplacement(object, stored)], undefined, [], goal.unnamedBy);
  return true;
}

/** Shows pictures on their way where they will stay. */
export function showWaiting(desk: PictureDesk | null, uploads: readonly PictureUpload[]): void {
  const view = desk?.session?.view;
  if (view === undefined) return;
  const waiting = uploads
    .map(({ picture }) => waitingImage(picture, view))
    .filter((image) => image !== null);
  desk?.preview('pictures', waiting);
}
