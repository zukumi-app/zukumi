import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { idSchema, languageSchema, type Id, type Language } from '@zukumi/model';
import {
  templateSaveSchema,
  type InsertedTemplate,
  type OwnTemplate,
  type Page,
  type TemplateSave,
} from '@zukumi/model/service';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { sendJson } from '../http/compression.ts';
import { cursorSchema } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { isTemplateKey, type TemplateKey } from './catalogue.ts';
import { OwnTemplates } from './own-templates.ts';
import { Templates } from './templates.ts';
import { Inject } from '../inject.ts';

const templateKeySchema = z.string().refine(isTemplateKey);

@Controller('api')
@UseGuards(SessionGuard)
export class TemplatesController {
  private readonly templates: Templates;
  private readonly ownTemplates: OwnTemplates;
  private readonly limits: RequestLimits;

  constructor(
    @Inject(Templates) templates: Templates,
    @Inject(OwnTemplates) ownTemplates: OwnTemplates,
    @Inject(RequestLimits) limits: RequestLimits,
  ) {
    this.templates = templates;
    this.ownTemplates = ownTemplates;
    this.limits = limits;
  }

  @Get('template-offers')
  async offers(
    @Query('language', new SchemaPipe(languageSchema)) language: Language,
    @Headers('accept-encoding') accepted: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    await sendJson(reply, this.templates.offersIn(language), accepted);
  }

  /** What a template puts on a board, for whoever wants to see it before. */
  @Get('template-offers/:template')
  async preview(
    @Param('template', new SchemaPipe(templateKeySchema, 'not_found')) template: TemplateKey,
    @Query('language', new SchemaPipe(languageSchema)) language: Language,
    @Headers('accept-encoding') accepted: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const objects = this.templates.objectsOf(language, template);
    await sendJson(reply, JSON.stringify({ objects }), accepted);
  }

  /** Tabs that were open before an update only know templates that no longer exist. */
  @Get('templates')
  list(): { templates: readonly never[] } {
    return { templates: [] };
  }

  @Post('boards/:board/templates/:template')
  insert(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('template', new SchemaPipe(templateKeySchema, 'not_found')) template: TemplateKey,
    @Headers('idempotency-key') key: unknown,
  ): Promise<InsertedTemplate> {
    return this.templates.insert(board, session, checkedKey(key), template);
  }

  @Get('own-templates')
  listOwn(
    @CurrentSession() session: Session,
    @Query('cursor', new SchemaPipe(cursorSchema)) cursor: string | undefined,
  ): Promise<Page<OwnTemplate>> {
    return this.ownTemplates.list(session, cursor);
  }

  @Post('own-templates')
  save(
    @CurrentSession() session: Session,
    @Headers('idempotency-key') key: unknown,
    @Body(new SchemaPipe(templateSaveSchema)) choice: TemplateSave,
  ): Promise<OwnTemplate> {
    if (!this.limits.boardCopiesPerPerson.take(session.person.id)) {
      throw new ProblemException('rate_limited');
    }
    return this.ownTemplates.save(session, checkedKey(key), choice);
  }

  @Delete('own-templates/:template')
  @HttpCode(204)
  delete(
    @CurrentSession() session: Session,
    @Param('template', idPipe) template: Id,
  ): Promise<void> {
    return this.ownTemplates.delete(session, template);
  }

  @Post('boards/:board/own-templates/:template')
  insertOwn(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('template', idPipe) template: Id,
    @Headers('idempotency-key') key: unknown,
  ): Promise<InsertedTemplate> {
    if (!this.limits.boardCopiesPerPerson.take(session.person.id)) {
      throw new ProblemException('rate_limited');
    }
    return this.ownTemplates.insert(board, session, checkedKey(key), template);
  }
}

function checkedKey(key: unknown): Id {
  return new SchemaPipe(idSchema).transform(key);
}
