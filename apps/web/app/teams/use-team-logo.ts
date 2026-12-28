import { shallowRef, type ShallowRef } from 'vue';

interface ChosenLogo {
  readonly blob: Blob;
  readonly address: string;
}

export interface TeamLogo {
  /** A new picture, `null` to go without one, and `undefined` to leave it as it is. */
  readonly chosen: Readonly<ShallowRef<ChosenLogo | null | undefined>>;
  readonly isPreparing: Readonly<ShallowRef<boolean>>;
  /** Somebody wants to save while the picture is not ready yet. */
  readonly isWaiting: Readonly<ShallowRef<boolean>>;
  readonly choose: (file: File) => void;
  readonly remove: () => void;
  /** Whether the team can be saved now. Only the first of several calls goes on. */
  readonly whenReady: () => Promise<boolean>;
  /** Whoever closes the dialog no longer wants to save. */
  readonly close: () => void;
}

function letGo(logo: ChosenLogo | null | undefined): void {
  if (logo !== null && logo !== undefined) URL.revokeObjectURL(logo.address);
}

/** The logo while somebody chooses it. */
export function useTeamLogo(ports: {
  readonly prepare: (file: File) => Promise<Blob>;
  readonly refused: (error: unknown) => void;
}): TeamLogo {
  const chosen = shallowRef<ChosenLogo | null | undefined>();
  const [isPreparing, isWaiting] = [shallowRef(false), shallowRef(false)];
  let preparing: Promise<boolean> | null = null;
  let isClosed = false;

  const set = (next: ChosenLogo | null | undefined): void => {
    letGo(chosen.value);
    chosen.value = next;
  };

  async function prepare(file: File): Promise<boolean> {
    isPreparing.value = true;
    try {
      const blob = await ports.prepare(file);
      if (!isClosed) set({ blob, address: URL.createObjectURL(blob) });
      return !isClosed;
    } catch (error) {
      ports.refused(error);
      return false;
    } finally {
      preparing = null;
      isPreparing.value = false;
    }
  }

  return {
    chosen,
    isPreparing,
    isWaiting,
    choose: (file) => {
      preparing = prepare(file);
    },
    remove: () => {
      set(null);
    },
    whenReady: async () => {
      if (preparing === null) return true;
      if (isWaiting.value) return false;
      isWaiting.value = true;
      const isUsable = await preparing;
      isWaiting.value = false;
      return isUsable;
    },
    close: () => {
      isClosed = true;
      set(undefined);
    },
  };
}
