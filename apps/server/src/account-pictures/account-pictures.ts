import { Readable } from 'node:stream';
import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleInit } from '@nestjs/common';
import { limits, type Id } from '@zukumi/model';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { demoPortraits } from '../identity/demo-portraits.ts';
import type { ExternalIdentity } from '../identity/identity-provider.ts';
import type { OidcSettings } from '../identity/oidc-client.ts';
import { shownPicture } from '../identity/people.ts';
import type { Session } from '../identity/sessions.ts';
import { SignInNews } from '../identity/sign-in-news.ts';
import { Inject } from '../inject.ts';
import { describeError } from '../log.ts';
import type { ImageType } from '../media/image-cleaner.ts';
import { Media, type NewPicture, type PictureOwner } from '../media/media.ts';
import { DATABASE, OIDC } from '../tokens.ts';
import { DownloadRefused, downloadPicture, type PictureSource } from './download-picture.ts';

type Download = (source: PictureSource) => Promise<Buffer | null>;

/** Pictures of people, as the provider has them. */
@Injectable()
export class AccountPictures implements OnModuleInit, OnApplicationBootstrap {
  private readonly logger = new Logger(AccountPictures.name);
  private readonly database: Database;
  private readonly media: Media;

  private readonly news: SignInNews;
  private readonly settings: OidcSettings | null;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(Media) media: Media,
    @Inject(SignInNews) news: SignInNews,
    @Inject(OIDC) settings: OidcSettings | null,
  ) {
    this.database = database;
    this.media = media;
    this.news = news;
    this.settings = settings;
  }

  onModuleInit(): void {
    this.news.listen((identity) => {
      void this.follow(identity);
    });
  }

  /** Whoever switches pictures off wants to keep none. */
  async onApplicationBootstrap(): Promise<void> {
    if (this.settings?.picture !== null) return;
    await this.database.deleteFrom('account_picture').execute();
  }

  /** The setup gives them to the demo people, but only knows the database. */
  async placeDemoPortraits(): Promise<void> {
    for (const portrait of demoPortraits) await this.media.place(portrait.id, portrait);
  }

  /** Takes over the picture of somebody who has just signed in. Never fails, like the renewal. */
  async follow(
    { issuer, subject, findPicture }: ExternalIdentity,
    download?: Download,
  ): Promise<void> {
    if (findPicture === undefined) return;
    try {
      const source = await findPicture();
      if (source === 'refused') {
        this.logger.warn('picture of a person not renewed', { code: 'not_allowed' });
        return;
      }
      const account = await this.database
        .selectFrom('account')
        .select(['id', 'organization_id as organization'])
        .where('issuer', '=', issuer)
        .where('subject', '=', subject)
        .executeTakeFirst();
      if (account === undefined) return;
      const { id, organization } = account;
      if (source === 'none') await this.remove(id);
      else await this.renew({ person: { id }, organization }, source, download);
    } catch (error) {
      this.logger.warn('picture of a person not renewed', describeError(error));
    }
  }

  /**
   * Takes over what the provider has now. Never fails, because nobody waits for it. After a failure the
   * picture there is stays.
   */
  async renew(
    owner: PictureOwner,
    source: PictureSource,
    download: Download = downloadPicture,
  ): Promise<void> {
    try {
      const bytes = await download(source);
      if (bytes === null) await this.remove(owner.person.id);
      else await this.put(owner, bytes);
    } catch (error) {
      const reason = error instanceof DownloadRefused ? { code: error.code } : describeError(error);
      this.logger.warn('picture of a person not renewed', reason);
    }
  }

  async remove(account: Id): Promise<void> {
    await this.database.deleteFrom('account_picture').where('account_id', '=', account).execute();
  }

  /** For everybody with an account in the same organization. */
  async find(
    { person, organization }: Session,
    account: Id,
    picture: Id,
  ): Promise<{ type: ImageType; checksum: Buffer }> {
    const found = await this.database
      .selectFrom('account_picture')
      .innerJoin('account', 'account.id', 'account_picture.account_id')
      .select(['account_picture.type', 'account_picture.sha256 as checksum'])
      .where('account_picture.id', '=', picture)
      // Whoever has chosen the figure is not to be found by an address from before.
      .where((where) =>
        where.or([
          where('account.id', '=', person.id),
          where(shownPicture('account.id'), '=', picture),
        ]),
      )
      .where('account.id', '=', account)
      .where('account.organization_id', '=', organization)
      .executeTakeFirst();
    if (found === undefined) throw new ProblemException('not_found');
    return found;
  }

  private async put(owner: PictureOwner, bytes: Buffer): Promise<void> {
    await this.media.addSquare(owner, Readable.from([bytes]), limits.personPictureEdge, (picture) =>
      this.replace(owner.person.id, picture),
    );
  }

  /** The same picture keeps its id, so browsers do not load it anew. The keeper deletes the new file. */
  private async replace(account: Id, { id, type, bytes, checksum }: NewPicture): Promise<void> {
    await this.database.transaction().execute(async (transaction) => {
      const present = await transaction
        .selectFrom('account_picture')
        .select('sha256')
        .where('account_id', '=', account)
        .executeTakeFirst();
      if (present?.sha256.equals(checksum) === true) return;
      await transaction.deleteFrom('account_picture').where('account_id', '=', account).execute();
      await transaction
        .insertInto('account_picture')
        .values({ id, account_id: account, type, bytes: bytes.length, sha256: checksum })
        .execute();
    });
  }
}
