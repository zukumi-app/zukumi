import { Injectable } from '@nestjs/common';
import type { Id, Language } from '@zukumi/model';
import {
  templateKeys,
  type InsertedTemplate,
  type Template,
  type TemplateKey,
} from '@zukumi/model/service';
import type { Session } from '../identity/sessions.ts';
import { buildTemplate, type BuiltTemplate } from './build-template.ts';
import { TemplateInsertion } from './template-insertion.ts';
import { Inject } from '../inject.ts';

/** Prepared boards for typical meetings. */
@Injectable()
export class Templates {
  /** The content never changes while the server runs. */
  private readonly built = new Map<string, BuiltTemplate>();

  private readonly insertion: TemplateInsertion;

  constructor(@Inject(TemplateInsertion) insertion: TemplateInsertion) {
    this.insertion = insertion;
  }

  list(language: Language): Template[] {
    return templateKeys.map((key) => {
      const { steps, ...template } = this.templateIn(language, key);
      return { ...template, activities: steps.map(({ activity }) => activity.type) };
    });
  }

  /** Uses the language of the board, whoever puts it there. */
  insert(board: Id, session: Session, key: Id, template: TemplateKey): Promise<InsertedTemplate> {
    return this.insertion.insert(board, session, {
      key,
      contentIn: (language) => this.templateIn(language, template),
    });
  }

  private templateIn(language: Language, key: TemplateKey): BuiltTemplate {
    const name = `${language}/${key}`;
    const template = this.built.get(name) ?? buildTemplate(key, language);
    this.built.set(name, template);
    return template;
  }
}
