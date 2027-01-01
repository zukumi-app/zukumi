import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { idSchema, type Id } from '@zukumi/model';
import {
  domainsCheckSchema,
  handoverSchema,
  deletionOrderSchema,
  linkDaysSchema,
  longestLinkDaysInOldTabs,
  organizationChangeSchema,
  loggedActionSchema,
  roleChangeSchema,
  type AccountRow,
  type AccountsOutside,
  type AuditEvent,
  type Belongings,
  type DomainsCheck,
  type Handover,
  type DeletionOrder,
  type OrderedDeletion,
  type Organization,
  type OrganizationPatch,
  type Page,
  type RecordedAction,
  type RoleChange,
} from '@zukumi/model/service';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { cursorSchema } from '../http/cursor.ts';
import { idPipe, SchemaPipe, versionTagPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { AdministratorGuard } from './administrator.guard.ts';
import { AuditReader } from './audit-reader.ts';
import { ManagedAccounts } from './managed-accounts.ts';
import { OrganizationSettingsStore } from './organization-settings.ts';
import { Inject } from '../inject.ts';

const cursorPipe = new SchemaPipe(cursorSchema);
/** What the tab understands. Older tabs do not say. */
const tabSchema = z.object({
  /** The longest validity of links. */
  linkDays: z.string().transform(Number).pipe(linkDaysSchema).catch(longestLinkDaysInOldTabs),
  /** Whether it knows the choice about hidden pointers, and the plugins. */
  pointers: z
    .literal('1')
    .transform(() => true)
    .catch(false),
});

type LaterPart = 'allowsHidingPointer' | 'plugins';
/** The settings for one tab. */
type ShownOrganization = Omit<Organization, LaterPart> & Partial<Pick<Organization, LaterPart>>;

@Controller('api/organization')
@UseGuards(SessionGuard, AdministratorGuard)
export class OrganizationController {
  private readonly settings: OrganizationSettingsStore;
  private readonly accounts: ManagedAccounts;
  private readonly audit: AuditReader;

  constructor(
    @Inject(OrganizationSettingsStore) settings: OrganizationSettingsStore,
    @Inject(ManagedAccounts) accounts: ManagedAccounts,
    @Inject(AuditReader) audit: AuditReader,
  ) {
    this.settings = settings;
    this.accounts = accounts;
    this.audit = audit;
  }

  @Get()
  async show(
    @CurrentSession() { organization }: Session,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<ShownOrganization> {
    return answerWith(reply, await this.settings.of(organization));
  }

  @Patch()
  async change(
    @CurrentSession() session: Session,
    @Headers('if-match') tag: unknown,
    @Body(new SchemaPipe(organizationChangeSchema)) patch: OrganizationPatch,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<ShownOrganization> {
    const version = versionTagPipe.transform(tag);
    return answerWith(reply, await this.settings.change(session, version, patch));
  }

  @Post('domains-check')
  @HttpCode(200)
  checkDomains(
    @CurrentSession() { organization }: Session,
    @Body(new SchemaPipe(domainsCheckSchema)) check: DomainsCheck,
  ): Promise<AccountsOutside> {
    return this.settings.countOutside(organization, check);
  }

  @Get('accounts')
  listAccounts(
    @CurrentSession() { organization }: Session,
    @Query('cursor', cursorPipe) cursor: string | undefined,
  ): Promise<Page<AccountRow>> {
    return this.accounts.list(organization, cursor);
  }

  @Patch('accounts/:account')
  @HttpCode(204)
  async changeRole(
    @CurrentSession() session: Session,
    @Param('account', idPipe) account: Id,
    @Body(new SchemaPipe(roleChangeSchema)) { role }: RoleChange,
  ): Promise<void> {
    await this.accounts.changeRole(session, account, role);
  }

  @Put('accounts/:account/block')
  @HttpCode(204)
  async block(
    @CurrentSession() session: Session,
    @Param('account', idPipe) account: Id,
  ): Promise<void> {
    await this.accounts.block(session, account);
  }

  @Delete('accounts/:account/block')
  @HttpCode(204)
  async unblock(
    @CurrentSession() session: Session,
    @Param('account', idPipe) account: Id,
  ): Promise<void> {
    await this.accounts.unblock(session, account);
  }

  @Post('accounts/:account/deletion')
  @HttpCode(200)
  orderDeletion(
    @CurrentSession() session: Session,
    @Param('account', idPipe) account: Id,
    @Body(new SchemaPipe(deletionOrderSchema)) { boardsUsedByOthers }: DeletionOrder,
  ): Promise<OrderedDeletion> {
    return this.accounts.orderDeletion(session, account, boardsUsedByOthers);
  }

  @Delete('accounts/:account/deletion')
  @HttpCode(204)
  async cancelDeletion(
    @CurrentSession() session: Session,
    @Param('account', idPipe) account: Id,
  ): Promise<void> {
    await this.accounts.cancelDeletion(session, account);
  }

  @Get('accounts/:account/belongings')
  belongings(
    @CurrentSession() session: Session,
    @Param('account', idPipe) account: Id,
  ): Promise<Belongings> {
    return this.accounts.belongings(session, account);
  }

  @Delete('accounts/:account/links')
  @HttpCode(204)
  async revokeLinks(
    @CurrentSession() session: Session,
    @Param('account', idPipe) account: Id,
  ): Promise<void> {
    await this.accounts.revokeLinks(session, account);
  }

  @Post('accounts/:account/handover')
  @HttpCode(204)
  async handOver(
    @CurrentSession() session: Session,
    @Param('account', idPipe) account: Id,
    @Body(new SchemaPipe(handoverSchema)) handover: Handover,
  ): Promise<void> {
    await this.accounts.handOver(session, account, handover);
  }

  @Get('audit')
  readAudit(
    @CurrentSession() { person }: Session,
    @Query('action', new SchemaPipe(loggedActionSchema.optional()))
    action: RecordedAction | undefined,
    @Query('actor', new SchemaPipe(idSchema.optional())) actor: Id | undefined,
    @Query('cursor', cursorPipe) cursor: string | undefined,
  ): Promise<Page<AuditEvent>> {
    return this.audit.read(person.id, { action, actor }, cursor);
  }
}

/** With the version, and only with what the tab understands. */
function answerWith(reply: FastifyReply, organization: Organization): ShownOrganization {
  const { linkDays, pointers } = tabSchema.parse(reply.request.query);
  const { allowsHidingPointer, plugins, ...known } = organization;
  reply.header('etag', `"${String(known.version)}"`);
  return {
    ...known,
    longestLinkDays: Math.min(known.longestLinkDays, linkDays),
    ...(pointers && { allowsHidingPointer, plugins }),
  };
}
