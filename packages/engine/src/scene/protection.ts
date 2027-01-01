import {
  areTextsLocked,
  holdersOfUnchangeable,
  isVeiled,
  type BoardObject,
  type DocumentView,
  type Id,
} from '@zukumi/model';

/** What a person may not change on a board. */
export class Protection {
  #mayProtect = false;
  /** What holds something the person may not change. Null once anything has changed. */
  #anchors: ReadonlySet<Id> | null = null;

  /** Whether the person may change protected objects. Returns whether that is new. */
  setMayProtect(mayProtect: boolean): boolean {
    if (mayProtect === this.#mayProtect) return false;
    this.#mayProtect = mayProtect;
    this.#anchors = null;
    return true;
  }

  /** The objects have changed. */
  forget(): void {
    this.#anchors = null;
  }

  isProtected(object: BoardObject): boolean {
    return isVeiled(object) || (object.props.protected && !this.#mayProtect);
  }

  isFixed(object: BoardObject): boolean {
    return object.props.locked || this.isProtected(object);
  }

  isTextFixed(object: BoardObject): boolean {
    return areTextsLocked(object) || this.isProtected(object);
  }

  isAnchored(object: BoardObject, view: DocumentView): boolean {
    this.#anchors ??= holdersOfUnchangeable(view, this.#mayProtect);
    return this.#anchors.has(object.id);
  }
}
