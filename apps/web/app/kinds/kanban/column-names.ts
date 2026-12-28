import {
  columnTitleField,
  kanbanColumnsOf,
  plainText,
  type Id,
  type ObjectOf,
} from '@zukumi/model';

type Translate = (key: 'kanban.unnamed', values: { number: number }) => string;

/** Columns from left to right. Without a title they are told apart by their number. */
export function columnNames(
  { props, texts }: ObjectOf<'kanban'>,
  text: Translate,
): { readonly id: Id; readonly name: string }[] {
  return kanbanColumnsOf(props).map(({ id }, index) => {
    const title = texts[columnTitleField(id)]?.content;
    const name = title === undefined ? '' : plainText(title);
    return { id, name: name === '' ? text('kanban.unnamed', { number: index + 1 }) : name };
  });
}
