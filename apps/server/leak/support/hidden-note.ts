import type { Id, Point, RichText } from '@zukumi/model';
import type { Writer } from './writer.ts';

/** Every line becomes a paragraph. */
function paragraphs(text: string): RichText {
  return {
    type: 'doc',
    content: text
      .split('\n')
      .map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })),
  };
}

export class HiddenNote {
  private readonly writer: Writer;
  readonly id: Id;
  private place: Point;

  constructor(writer: Writer, id: Id, place: Point) {
    this.writer = writer;
    this.id = id;
    this.place = place;
  }

  private text: string | null = null;

  async write(text: string): Promise<void> {
    this.text = text;
    await this.writer.send(this.id, this.place, paragraphs(text));
  }

  async move(place: Point): Promise<void> {
    this.place = place;
    await this.writer.send(this.id, place, paragraphs(this.text ?? ''));
  }

  async delete(): Promise<void> {
    await this.writer.send(this.id, this.place, null);
  }
}
