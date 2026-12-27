import { Inject, Injectable } from '@nestjs/common';
import {
  templateKeys,
  type Id,
  type InsertedTemplate,
  type Language,
  type Template,
  type TemplateKey,
} from '@zukumi/model';
import type { Session } from '../identity/sessions.ts';
import { buildTemplate, type BuiltTemplate } from './build-template.ts';
import { TemplateInsertion } from './template-insertion.ts';

/** Prepared boards for typical meetings. */
@Injectable()
export class Templates {
  /** The content never changes while the server runs. */
  private readonly built = new Map<string, BuiltTemplate>();

  constructor(@Inject(TemplateInsertion) private readonly insertion: TemplateInsertion) {}

  list(language: Language): Template[] {
    return templateKeys.map((key) => {
      const { steps, ...template } = this.templateIn(language, key);
      return { ...template, activities: steps.map(({ activity }) => activity.type) };
    });
  }

  /** Uses the language of the board, whoever puts it there. */
  insert(board: Id, session: Session, key: Id, template: TemplateKey): Promise<InsertedTemplate> {
    return this.insertion.insert(board, session, key, (language) =>
      this.templateIn(language, template),
    );
  }

  private templateIn(language: Language, key: TemplateKey): BuiltTemplate {
    const name = `${language}/${key}`;
    const template = this.built.get(name) ?? buildTemplate(key, language);
    this.built.set(name, template);
    return template;
  }
}
