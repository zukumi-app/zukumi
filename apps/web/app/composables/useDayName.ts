/** Writes out a day without a time, for the region of the person. */
export function useDayName(): (day: string) => string {
  const formats = useFormats();
  // The day has no zone. In any other than UTC it could become the one before.
  return (day) =>
    new Intl.DateTimeFormat(formats.value, { dateStyle: 'long', timeZone: 'UTC' }).format(
      new Date(day),
    );
}
