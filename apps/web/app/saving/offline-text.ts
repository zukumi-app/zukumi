/** Says that the connection is gone and, if something waits, how much. */
export function offlineText(text: ReturnType<typeof useText>, waitingObjects: number): string {
  return waitingObjects === 0
    ? text('saving.disconnected')
    : text('saving.offline', { count: waitingObjects });
}
