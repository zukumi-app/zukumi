import type { LaterArea } from '~~/i18n/areas';

type AreaLoader = <Part>(areas: LaterArea[], load: () => Promise<Part>) => () => Promise<Part>;

/** For parts of a page that load later: brings their texts along with the code. */
export function useAreaLoader(): AreaLoader {
  const { $areas, $i18n } = useNuxtApp();
  return (areas, load) => async () => {
    const [part] = await Promise.all([load(), $areas.need(areas, $i18n.locale.value)]);
    return part;
  };
}
