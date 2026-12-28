import { limits } from '@zukumi/model';
import { WebSocketServer } from 'ws';

/**
 * Pieces of one message that may wait for the rest. The largest message fits even if a network cuts it
 * into parts of 256 bytes. With many more, putting them together would hold up everybody else.
 */
const mostWaitingPieces = 4096;

/** Takes connections that were checked before. Compression stays off, because small messages gain little. */
export function createSocketServer(): WebSocketServer {
  return new WebSocketServer({
    noServer: true,
    clientTracking: false,
    maxPayload: limits.messageBytes,
    maxBufferedChunks: mostWaitingPieces,
    perMessageDeflate: false,
  });
}
