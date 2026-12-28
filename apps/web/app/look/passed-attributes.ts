import type { AcceptableValue, ApplyModifiers, ModelModifiers } from '@nuxt/ui';
import type { AnchorHTMLAttributes, InputHTMLAttributes } from 'vue';
import type { RouteLocationRaw } from 'vue-router';

/** What the fields of the library pass on to their input, but do not list. */
type PassedAttributes = Pick<InputHTMLAttributes, 'inputmode' | 'role' | 'onFocus' | 'onKeydown'>;

// The compiler joins these with the ones of the library, so parameters and values have to be the same.
declare module '@nuxt/ui' {
  interface InputProps<
    T extends AcceptableValue = AcceptableValue,
    Mod extends ModelModifiers = ModelModifiers,
  > extends PassedAttributes {
    modelValue?: ApplyModifiers<T, Mod>;
  }

  interface InputNumberProps<
    T extends number | null = number | null,
    Mod extends Pick<ModelModifiers, 'optional'> = Pick<ModelModifiers, 'optional'>,
  > extends PassedAttributes {
    modelValue?: T | (Mod extends { optional: true } ? undefined : never);
  }
}

declare module 'vue-router' {
  // The link hands everything else to its anchor.
  interface RouterLinkProps extends Pick<AnchorHTMLAttributes, 'target'> {
    to: RouteLocationRaw;
  }
}

declare module 'vue' {
  interface AriaAttributes {
    'aria-description'?: string | undefined;
  }
}
