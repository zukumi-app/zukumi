import { Injectable } from '@nestjs/common';
import { directionFor, type BoardObject, type Id, type Language } from '@zukumi/model';
import type { InsertedTemplate, TemplateOffer } from '@zukumi/model/service';
import type { Session } from '../identity/sessions.ts';
import { buildTemplate, readTemplateTexts, type BuiltTemplate } from './build-template.ts';
import { templateKeys, type TemplateKey } from './catalogue.ts';
import { TemplateInsertion } from './template-insertion.ts';
import { pictureOf } from './template-picture.ts';
import { Inject } from '../inject.ts';

/** Prepared boards for typical meetings. */
@Injectable()
export class Templates {
  /** The content never changes while the server runs. */
  private readonly built = new Map<Language, ReadonlyMap<TemplateKey, BuiltTemplate>>();
  private readonly offers = new Map<Language, string>();

  private readonly insertion: TemplateInsertion;

  constructor(@Inject(TemplateInsertion) insertion: TemplateInsertion) {
    this.insertion = insertion;
  }

  /** The list for the choice as JSON, because it is the same for everybody. */
  offersIn(language: Language): string {
    const known = this.offers.get(language);
    if (known !== undefined) return known;
    const templates = [...this.allIn(language).values()].map(
      ({ key, group, name, purpose, words, minutes, people, objects, cover }): TemplateOffer => ({
        ...{ key, group, name, purpose, words, minutes, people },
        picture: pictureOf(objects, cover, directionFor(language)),
      }),
    );
    const offers = JSON.stringify({ templates });
    this.offers.set(language, offers);
    return offers;
  }

  objectsOf(language: Language, key: TemplateKey): readonly BoardObject[] {
    return this.templateIn(language, key).objects;
  }

  /** Uses the language of the board, whoever puts it there. */
  insert(board: Id, session: Session, key: Id, template: TemplateKey): Promise<InsertedTemplate> {
    return this.insertion.insert(board, session, {
      key,
      contentIn: (language) => this.templateIn(language, template),
    });
  }

  private templateIn(language: Language, key: TemplateKey): BuiltTemplate {
    const template = this.allIn(language).get(key);
    if (template === undefined) throw new Error(`There is no template called "${key}"`);
    return template;
  }

  private allIn(language: Language): ReadonlyMap<TemplateKey, BuiltTemplate> {
    const known = this.built.get(language);
    if (known !== undefined) return known;
    const texts = readTemplateTexts(language);
    const all = new Map(
      templateKeys.map((key) => [key, buildTemplate(key, language, texts)] as const),
    );
    this.built.set(language, all);
    return all;
  }
}
