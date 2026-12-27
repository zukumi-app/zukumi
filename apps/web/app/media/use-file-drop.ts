import type { Point } from '@zukumi/model';
import { onBeforeUnmount, onMounted, type Ref } from 'vue';

/** Takes files that are dragged onto the canvas out of another program. */
export function useFileDrop(
  host: Readonly<Ref<HTMLElement | null>>,
  mayDrop: () => boolean,
  drop: (files: readonly File[], at: Point) => void,
): void {
  const bringsFiles = ({ dataTransfer }: DragEvent) =>
    dataTransfer?.types.includes('Files') === true;
  const isOverCanvas = ({ target }: DragEvent) =>
    target instanceof Node && host.value?.contains(target) === true;

  function onDragover(event: DragEvent): void {
    if (!bringsFiles(event) || event.dataTransfer === null) return;
    // Otherwise the browser would open the file in place of the board.
    event.preventDefault();
    event.dataTransfer.dropEffect = isOverCanvas(event) && mayDrop() ? 'copy' : 'none';
  }

  function onDrop(event: DragEvent): void {
    if (!bringsFiles(event) || event.dataTransfer === null) return;
    event.preventDefault();
    if (isOverCanvas(event) && mayDrop()) {
      drop([...event.dataTransfer.files], { x: event.clientX, y: event.clientY });
    }
  }

  onMounted(() => {
    document.addEventListener('dragover', onDragover);
    document.addEventListener('drop', onDrop);
  });
  onBeforeUnmount(() => {
    document.removeEventListener('dragover', onDragover);
    document.removeEventListener('drop', onDrop);
  });
}
