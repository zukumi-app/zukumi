import { acceptedFiles } from './picture-type';

/** Opens the dialog of the system. Nothing happens if the person closes it. */
export function chooseFiles(isSeveral: boolean, use: (files: File[]) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = acceptedFiles;
  input.multiple = isSeveral;
  input.addEventListener('change', () => {
    use([...(input.files ?? [])]);
  });
  input.click();
}
