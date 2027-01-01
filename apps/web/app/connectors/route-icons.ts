import type { ConnectorProps } from '@zukumi/model';
import type { IconName } from '../look/icons';

export const routeIcons: Readonly<Record<ConnectorProps['route'], IconName>> = {
  straight: 'routeStraight',
  curved: 'routeCurved',
  elbow: 'routeElbow',
};

export const captionIcons: Readonly<Record<ConnectorProps['textDirection'], IconName>> = {
  level: 'captionLevel',
  along: 'captionAlong',
  across: 'captionAcross',
};
