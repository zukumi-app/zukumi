import { createHash, randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { Injectable, Logger } from '@nestjs/common';
import { limits, without, type Id } from '@zukumi/model';
import type { StoredImage } from '@zukumi/model/service';
import { sql, type RawBuilder } from 'kysely';
import { BoardAccess } from '../access/board-access.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { readBody } from '../http/read-body.ts';
import type { Session } from '../identity/sessions.ts';
import { describeError } from '../log.ts';
import { CLOCK, DATABASE, IMAGE_CLEANER, MEDIA_STORE } from '../tokens.ts';
import { WithheldParts } from '../withheld/withheld-parts.ts';
import { secretPictures } from '../withheld/withheld-store.ts';
import type { CleanImage, ImageCleaner, ImageType } from './image-cleaner.ts';
import type { MediaStore } from './media-store.ts';
import { hasRoomFor, StorageUsage, type Storage } from './storage-usage.ts';
import { UploadPlaces } from './upload-places.ts';
import { needsOf } from '../needs.ts';

/** Makes pictures known whose files are there already. Belongs into the transaction of their owner. */
export type AddPictures = (transaction: Database) => Promise<void>;

export interface NewPicture extends CleanImage {
  readonly id: Id;
  readonly checksum: Buffer;
}

/** The largest picture takes two minutes with one megabit per second. */
const longestUploadMs = 5 * 60_000;

/** Far more than any copy takes. */
const longestCopyMs = 60 * 60_000;

interface MediaNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly cleaner: ImageCleaner;
  readonly store: MediaStore;
  readonly usage: StorageUsage;
  readonly withheld: WithheldParts;
}
export const mediaNeeds = needsOf<MediaNeeds>('Media', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  cleaner: IMAGE_CLEANER,
  store: MEDIA_STORE,
  usage: StorageUsage,
  withheld: WithheldParts,
});

/** Pictures on boards. Whoever may see the board may see them, checked with every request. */
@Injectable()
export class Media {
  private readonly logger = new Logger(Media.name);
  private readonly places = new UploadPlaces();

  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly cleaner: ImageCleaner;
  private readonly store: MediaStore;
  private readonly usage: StorageUsage;
  private readonly withheld: WithheldParts;

  constructor(
    @mediaNeeds.injected
    { database, clock, access, cleaner, store, usage, withheld }: MediaNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.cleaner = cleaner;
    this.store = store;
    this.usage = usage;
    this.withheld = withheld;
  }

  /** The same picture under the same id is no conflict, because the browser may have to repeat it. */
  async add(board: Id, person: Id, id: Id, body: Readable): Promise<StoredImage> {
    await this.access.require(board, person, 'edit_objects');
    // Before anything is read, because everything read stays in memory until the picture is stored.
    return this.places.during(person, async () => {
      const cleaned = await this.cleaner.clean(await readPicture(body));
      if (!cleaned.ok) throw new ProblemException(cleaned.code);
      const checksum = createHash('sha256').update(cleaned.image.bytes).digest();
      return this.keep(board, person, { ...cleaned.image, id, checksum });
    });
  }

  /**
   * A small square picture that belongs to no board. The work makes it known, and as long as it has not,
   * the keeper deletes the file.
   */
  async addSquare<T>(
    { person, organization }: Pick<Session, 'person' | 'organization'>,
    body: Readable,
    side: number,
    work: (picture: NewPicture) => Promise<T>,
  ): Promise<T> {
    const picture = await this.places.during(person.id, async () => {
      const cleaned = await this.cleaner.clean(await readPicture(body), side);
      if (!cleaned.ok) throw new ProblemException(cleaned.code);
      const checksum = createHash('sha256').update(cleaned.image.bytes).digest();
      return { ...cleaned.image, id: randomUUID(), checksum };
    });
    requireRoom([{ bytes: picture.bytes.length }], [await this.usage.ofOrganization(organization)]);
    const created = await this.withNew(picture.id, true, async () => {
      await this.orderCleanup(picture.id, longestCopyMs);
      await this.store.put(keyOf(picture.id, picture.checksum), picture.bytes);
      return { result: await work(picture) };
    });
    if (created === null) throw new Error('The work has not made the picture known');
    return created.result;
  }

  private async keep(board: Id, person: Id, picture: NewPicture): Promise<StoredImage> {
    // Without a lock on the organization, each upload on another board at the same moment can exceed its
    // limit by one picture. With one, all uploads would have to wait for each other.
    // Sums up everything the organization has, so a picture that is there already does without it.
    const isKnown = await this.isKnown(this.database, board, picture);
    const organization = isKnown ? null : await this.usage.aroundBoard(board);
    if (organization !== null)
      await this.requireRoomFor(this.database, board, picture, organization);
    const key = keyOf(board, picture.checksum);
    const put = () => this.store.put(key, picture.bytes);
    return this.onBoard(board, [picture.checksum], async () => {
      await put();
      return this.access.change(board, person, 'edit_objects', async (transaction) => {
        const image = await this.register(transaction, board, picture, organization);
        // Somebody whose upload of the same picture has failed may just have removed the file.
        if (!(await this.store.has(key))) await put();
        return image;
      });
    });
  }

  /**
   * Every file for a board that exists gets there within this. First come the files, then the board
   * hears of them. If anything fails in between, whatever it is, those go that the board does not know.
   */
  private async onBoard<T>(
    board: Id,
    checksums: readonly Buffer[],
    work: () => Promise<T>,
  ): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (checksums.length > 0) {
        await this.access
          .tidy(board, (transaction) => this.discard(transaction, board, checksums))
          .catch((failure: unknown) => {
            // Must not hide what went wrong first. The keeper finds the files in its daily run.
            this.logger.error('files are left', describeError(failure));
          });
      }
      throw error;
    }
  }

  /**
   * The same for a board or template that comes into being with its files. `null` if a request with the
   * same key was faster. The keeper deletes what is left, because it makes sure that nothing came of it.
   */
  private async withNew<T>(target: Id, hasFiles: boolean, work: () => Promise<T | null>) {
    const abandon = async () => {
      if (hasFiles) await this.orderCleanup(target, 0);
    };
    let created: T | null;
    try {
      created = await work();
    } catch (error) {
      // After any other failure, the order from before the first file does the same a little later.
      if (error instanceof ProblemException) await abandon();
      throw error;
    }
    if (created === null) await abandon();
    return created;
  }

  /** What a browser needs to know whether it already has the picture. */
  async find(board: Id, session: Session, id: Id): Promise<{ type: ImageType; checksum: Buffer }> {
    await this.access.require(board, session.person.id, 'view');
    const found = await this.database
      .selectFrom('media')
      .select(['type', 'sha256 as checksum'])
      .where('id', '=', id)
      .where('board_id', '=', board)
      .executeTakeFirst();
    // Somebody may still know the id from before it was hidden.
    if (found === undefined || (await this.withheld.hidePicture(board, session, id))) {
      throw new ProblemException('not_found');
    }
    return found;
  }

  /** Of a board, or of something else that has pictures of its own. */
  async read(owner: Id, checksum: Buffer): Promise<Readable> {
    const picture = await this.store.get(keyOf(owner, checksum));
    if (picture === null) throw new ProblemException('unavailable');
    return picture;
  }

  /**
   * Copies the files of the images to a new board, which the work creates. A file that is missing
   * already is missing in the copy, too, and so are pictures that are hidden right now. The work
   * must not show those.
   */
  async copyToBoard<T>(
    from: Id,
    to: Id,
    images: ReadonlyMap<Id, Id>,
    create: (add: AddPictures) => Promise<T | null>,
  ): Promise<T | null> {
    const secret = await secretPictures(this.database, from);
    const rows = await this.database
      .selectFrom('media')
      .selectAll()
      .where('board_id', '=', from)
      .where('id', '=', anyOf([...images.keys()].filter((id) => !secret.has(id))))
      .execute();
    const now = this.clock.now();
    const copies = rows.flatMap(({ id, ...row }) => {
      const copy = images.get(id);
      return copy === undefined
        ? []
        : [{ ...without(row, 'unused_since'), id: copy, board_id: to, created_at: now }];
    });
    return this.withNew(to, rows.length > 0, async () => {
      await this.copyFiles(from, to, rows, async () => [await this.usage.aroundBoard(from)]);
      return create(async (transaction) => {
        if (copies.length > 0) await transaction.insertInto('media').values(copies).execute();
      });
    });
  }

  /** The same for a new template, which gets pictures of its own. */
  async copyToTemplate<T>(
    board: Id,
    template: Id,
    images: ReadonlyMap<Id, Id>,
    create: (add: AddPictures) => Promise<T | null>,
  ): Promise<T | null> {
    const secret = await secretPictures(this.database, board);
    const rows = await this.database
      .selectFrom('media')
      .select(['id', 'type', 'width', 'height', 'bytes', 'sha256'])
      .where('board_id', '=', board)
      .where('id', '=', anyOf([...images.keys()].filter((id) => !secret.has(id))))
      .execute();
    const copies = rows.flatMap(({ id, ...row }) => {
      const copy = images.get(id);
      return copy === undefined ? [] : [{ ...row, id: copy, template_id: template }];
    });
    return this.withNew(template, rows.length > 0, async () => {
      await this.copyFiles(board, template, rows, async () => [
        await this.usage.aroundBoard(board),
      ]);
      return create(async (transaction) => {
        if (copies.length > 0)
          await transaction.insertInto('template_media').values(copies).execute();
      });
    });
  }

  /** And back to a board, where the pictures count like all others. */
  async copyFromTemplate<T>(
    template: Id,
    board: Id,
    images: ReadonlyMap<Id, Id>,
    insert: (add: AddPictures) => Promise<T>,
  ): Promise<T> {
    const rows = await this.database
      .selectFrom('template_media')
      .select(['id', 'type', 'width', 'height', 'bytes', 'sha256'])
      .where('template_id', '=', template)
      .where('id', '=', anyOf([...images.keys()]))
      .execute();
    const storages = async (database: Database) => [
      await this.usage.ofBoard(board, database),
      await this.usage.aroundBoard(board, database),
    ];
    const now = this.clock.now();
    const copies = rows.flatMap(({ id, ...row }) => {
      const copy = images.get(id);
      return copy === undefined ? [] : [{ ...row, id: copy, board_id: board, created_at: now }];
    });
    const add: AddPictures = async (transaction) => {
      if (copies.length === 0) return;
      // Somebody else may have used up the space since.
      requireRoom(copies, await storages(transaction));
      // A request with the same picture that has failed may have removed its file since. No longer,
      // once the board is locked.
      for (const { sha256 } of copies) {
        const key = keyOf(board, sha256);
        if (!(await this.store.has(key))) await this.store.copy(keyOf(template, sha256), key);
      }
      await transaction.insertInto('media').values(copies).execute();
    };
    const checksums = rows.map(({ sha256 }) => sha256);
    return this.onBoard(board, checksums, async () => {
      await this.copyFiles(template, board, rows, () => storages(this.database));
      return insert(add);
    });
  }

  /** From one board or template to another. Copies nothing if there is not enough room for all. */
  private async copyFiles(
    from: Id,
    to: Id,
    pictures: readonly { readonly bytes: number; readonly sha256: Buffer }[],
    storages: () => Promise<readonly Storage[]>,
  ): Promise<void> {
    if (pictures.length === 0) return;
    requireRoom(pictures, await storages());
    await this.orderCleanup(to, longestCopyMs);
    const checksums = new Map(pictures.map(({ sha256 }) => [sha256.toString('hex'), sha256]));
    for (const checksum of checksums.values()) {
      const isThere = await this.store.copy(keyOf(from, checksum), keyOf(to, checksum));
      if (!isThere) this.logger.warn('picture is missing');
    }
  }

  /**
   * Has to be there before the first file is copied. If the copy is never finished, for whatever
   * reason, its files belong to nothing, and the keeper deletes them. By then it is certain whether the
   * copy exists, and if it does, nothing happens.
   */
  private async orderCleanup(target: Id, afterMs: number): Promise<void> {
    const now = this.clock.now();
    await this.database
      .insertInto('deletion_order')
      .values({
        id: randomUUID(),
        kind: 'files',
        target,
        ordered_at: now,
        next_attempt_at: new Date(now.getTime() + afterMs),
      })
      .execute();
  }

  /** Whether the board has the picture already. Fails if another one has its id. */
  private async isKnown(
    database: Database,
    board: Id,
    { id, checksum }: NewPicture,
  ): Promise<boolean> {
    const known = await database
      .selectFrom('media')
      .select(['board_id', 'sha256'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (known === undefined) return false;
    if (known.board_id === board && known.sha256.equals(checksum)) return true;
    throw new ProblemException('id_taken');
  }

  private async requireRoomFor(
    database: Database,
    board: Id,
    { bytes }: NewPicture,
    organization: Storage,
  ): Promise<void> {
    const ofBoard = await this.usage.ofBoard(board, database);
    requireRoom([{ bytes: bytes.length }], [ofBoard, organization]);
  }

  /** Needs the lock of the board, otherwise two uploads could share the last free space. */
  private async register(
    transaction: Database,
    board: Id,
    picture: NewPicture,
    /** `null` if the picture was there a moment ago. */
    organization: Storage | null,
  ): Promise<StoredImage> {
    const { id, type, width, height, bytes, checksum } = picture;
    if (await this.isKnown(transaction, board, picture)) {
      await transaction
        .updateTable('media')
        .set({ unused_since: null })
        .where('id', '=', id)
        .where('unused_since', 'is not', null)
        .execute();
      return { id, width, height };
    }
    const storage = organization ?? (await this.usage.aroundBoard(board, transaction));
    await this.requireRoomFor(transaction, board, picture, storage);
    await transaction
      .insertInto('media')
      .values({
        id,
        board_id: board,
        type,
        width,
        height,
        bytes: bytes.length,
        sha256: checksum,
        created_at: this.clock.now(),
      })
      .execute();
    return { id, width, height };
  }

  /** Needs the lock of the board. Keeps files that belong to other pictures of the board as well. */
  private async discard(
    transaction: Database,
    board: Id,
    checksums: readonly Buffer[],
  ): Promise<void> {
    for (const checksum of checksums) {
      const other = await transaction
        .selectFrom('media')
        .select('id')
        .where('board_id', '=', board)
        .where('sha256', '=', checksum)
        .limit(1)
        .executeTakeFirst();
      if (other === undefined) await this.store.delete(keyOf(board, checksum));
    }
  }
}

function readPicture(body: Readable): Promise<Buffer> {
  return readBody(body, { bytes: limits.imageBytes, milliseconds: longestUploadMs });
}

function requireRoom(
  pictures: readonly { readonly bytes: number }[],
  storages: readonly Storage[],
): void {
  const bytes = pictures.reduce((sum, picture) => sum + picture.bytes, 0);
  if (bytes > 0 && !storages.every((storage) => hasRoomFor(bytes, storage))) {
    throw new ProblemException('quota_exceeded');
  }
}

/** The same picture twice on a board or in a template is stored once. They share nothing. */
function keyOf(place: Id, checksum: Buffer): string {
  return `${place}/${checksum.toString('hex')}`;
}

function anyOf(ids: readonly Id[]): RawBuilder<Id> {
  return sql<Id>`any(${ids}::uuid[])`;
}
