import type { IconName } from '../look/icons';
import { routeIcons } from './route-icons';
import type { ConnectorBar } from './connector-bar';

/** The button represents all three rows, each row keeps its own selection. */
export function lineIcon({ route, strokeWidth, strokeStyle }: ConnectorBar): IconName | undefined {
  if (route === undefined || strokeWidth === undefined || strokeStyle === undefined) return;
  return routeIcons[route];
}
