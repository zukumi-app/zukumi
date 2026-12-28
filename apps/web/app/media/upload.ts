import type { Id } from '@zukumi/model';
import { storedImageSchema, type StoredImage } from '@zukumi/model/service';
import { ApiError, refusal, senderHeaders } from '../api/request';
import { picturePath } from './picture-source';

export interface UploadOptions {
  /** From 0 to 1. */
  onProgress: (share: number) => void;
  readonly signal: AbortSignal;
}

/** A silent line counts as lost. How long a slow one may take is up to the server. */
const longestSilence = 30_000;

/** Sends a picture. Only the older interface of the browser reports the progress. */
export function uploadPicture(
  board: Id,
  media: Id,
  blob: Blob,
  { onProgress, signal }: UploadOptions,
): Promise<StoredImage> {
  return new Promise((resolve, reject) => {
    const call = new XMLHttpRequest();
    let silence: ReturnType<typeof setTimeout> | undefined;
    const abort = (): void => {
      call.abort();
    };
    const listen = (): void => {
      clearTimeout(silence);
      silence = setTimeout(abort, longestSilence);
    };
    call.upload.onprogress = ({ loaded, total }) => {
      listen();
      onProgress(total === 0 ? 0 : loaded / total);
    };
    call.onloadend = () => {
      clearTimeout(silence);
      signal.removeEventListener('abort', abort);
      const answer = answerOf(call);
      if (answer instanceof ApiError) reject(answer);
      else resolve(answer);
    };
    call.open('PUT', picturePath(board, media));
    const headers = { 'content-type': blob.type, ...senderHeaders() };
    for (const [name, value] of Object.entries(headers)) call.setRequestHeader(name, value);
    signal.addEventListener('abort', abort);
    listen();
    call.send(blob);
  });
}

function answerOf({ status, responseText }: XMLHttpRequest): StoredImage | ApiError {
  if (status === 0) return new ApiError('offline');
  const body = parsed(responseText);
  if (status !== 201) return refusal(status, body);
  const stored = storedImageSchema.safeParse(body);
  return stored.success ? stored.data : new ApiError('unexpected');
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // The schemas refuse it like any other wrong answer.
    return undefined;
  }
}
