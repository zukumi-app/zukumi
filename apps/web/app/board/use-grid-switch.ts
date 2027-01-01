import { currentMe } from '../session/session';
import { useSwitch, type Switch } from '../settings/use-switch';

/** The grid as one click switches it, as fine as it was last. How fine, people choose in the settings. */
export function useGridSwitch(): Switch {
  const chosen = () => currentMe.value?.preferences;
  return useSwitch({
    isOn: () => (chosen()?.grid ?? 'off') !== 'off',
    change: (isOn) => ({ grid: isOn ? (chosen()?.gridStep ?? 'medium') : 'off' }),
    said: { on: 'board.menu.gridOn', off: 'board.menu.gridOff' },
  });
}
