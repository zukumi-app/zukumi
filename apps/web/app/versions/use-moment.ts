import { computed } from 'vue';

/** Day and time, for telling states of the board apart. */
export function useMoment(): (at: string) => string {
  const formats = useFormats();
  const format = computed(
    () => new Intl.DateTimeFormat(formats.value, { dateStyle: 'medium', timeStyle: 'short' }),
  );
  return (at) => format.value.format(new Date(at));
}
