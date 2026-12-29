/** What commands and drops change. Nothing of it is needed to show the board. */
export { arrangeOperations } from './arrange-commands.ts';
export {
  captionDragged,
  captionNudged,
  captionRemoval,
  cutBy,
  freeShare,
  shareNear,
  withCaption,
} from './captions.ts';
export { endMovedBy, loosenOperations, reverseOperations } from './connector-ends.ts';
export { editOperations } from './editing.ts';
export { Erasing } from './erasing.ts';
export { glideBetween } from '../camera/glide.ts';
export { followingObject, middleOfFollowing } from './following.ts';
export { RoomPlans } from './room-plans.ts';
export { deleteChosenLine, nudgeChosenLine } from './chosen-lines.ts';
export { asShown, fittedTo, scaledWith } from '../kinds/reshapes.ts';
export { insertStep, splitOperations } from './steps.ts';
