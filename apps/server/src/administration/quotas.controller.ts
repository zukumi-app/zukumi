import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import {
  fillLevel,
  type BoardUsage,
  type OrganizationUsage,
  type Usage,
} from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import { Documents } from '../document/documents.ts';
import { idPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { mebibyte, StorageUsage, type Storage } from '../media/storage-usage.ts';
import { AdministratorGuard } from './administrator.guard.ts';
import { OrganizationSettingsStore } from './organization-settings.ts';
import { Inject } from '../inject.ts';

/** How full boards and the organization are, so that the interface can warn in time. */
@Controller('api')
@UseGuards(SessionGuard)
export class QuotasController {
  private readonly access: BoardAccess;
  private readonly documents: Documents;
  private readonly storage: StorageUsage;
  private readonly settings: OrganizationSettingsStore;

  constructor(
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(Documents) documents: Documents,
    @Inject(StorageUsage) storage: StorageUsage,
    @Inject(OrganizationSettingsStore) settings: OrganizationSettingsStore,
  ) {
    this.access = access;
    this.documents = documents;
    this.storage = storage;
    this.settings = settings;
  }

  @Get('boards/:board/usage')
  async ofBoard(
    @CurrentSession() { person, organization }: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<BoardUsage> {
    await this.access.require(board, person.id, 'manage_access');
    const [{ quotas }, { objects }, ofBoard, ofOrganization] = await Promise.all([
      this.settings.of(organization),
      this.documents.open(board),
      this.storage.ofBoard(board),
      this.storage.ofOrganization(organization),
    ]);
    return {
      objects: { used: objects.length, limit: quotas.boardObjects },
      megabytes: inMegabytes(ofBoard),
      organization: fillLevel(inMegabytes(ofOrganization)),
    };
  }

  @Get('organization/usage')
  @UseGuards(AdministratorGuard)
  async ofOrganization(@CurrentSession() { organization }: Session): Promise<OrganizationUsage> {
    return { megabytes: inMegabytes(await this.storage.ofOrganization(organization)) };
  }
}

function inMegabytes({ usedBytes, limitBytes }: Storage): Usage {
  return { used: usedBytes / mebibyte, limit: limitBytes / mebibyte };
}
