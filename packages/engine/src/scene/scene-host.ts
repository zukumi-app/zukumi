import type { BoardObject, Id } from '@zukumi/model';
import type { SceneObject } from './scene-object.ts';

/** What the parts of a scene ask the whole for. */
export interface SceneHost {
  /** As of the latest change. */
  get: (id: Id) => SceneObject | undefined;
  all: () => Iterable<SceneObject>;
  /** From bottom to top. */
  readonly layers: readonly SceneObject[];
  /** The object as it is in the document, or as a gesture shows it. */
  current: (id: Id) => BoardObject | undefined;
  /** Whether only this person sees the object. */
  isApart: (id: Id) => boolean;
  /** Reports a mistake with one object, so that all others can still be seen. */
  attempt: <Result>(act: () => Result, otherwise: Result) => Result;
  onError: (error: unknown) => void;
}
