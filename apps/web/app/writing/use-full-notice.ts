import { limits } from '@zukumi/model';
import { showNotice } from '~/notice/notices';

/** Says how long a text can be. */
export function useFullNotice(): () => void {
  const text = useText();
  const formats = useFormats();
  return () => {
    const most = new Intl.NumberFormat(formats.value).format(limits.textCharactersWhileWriting);
    showNotice({ text: text('writing.full', { most }) });
  };
}
