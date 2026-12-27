/** Date and time in the region of the person. */
export function useMoment(): (time: string | number) => string {
  const formats = useFormats();
  const format = computed(
    () => new Intl.DateTimeFormat(formats.value, { dateStyle: 'long', timeStyle: 'short' }),
  );
  return (time) => format.value.format(new Date(time));
}
