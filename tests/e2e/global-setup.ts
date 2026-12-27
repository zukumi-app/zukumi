import { compose, needsStack } from './stack.ts';

export default function setup(): (() => void) | undefined {
  if (!needsStack) return undefined;
  compose('up', '--build', '--wait', '--quiet-pull', '--quiet-build');
  return () => {
    compose('down', '--volumes');
  };
}
