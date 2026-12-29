import type { Handlers } from './protocol';
import { readFile, type ReadingJob } from '../board-file/read-file';
import { readClipFor, type ClipJob } from '../clipboard/read-large-clip';
import { writeFile, type WritingJob } from '../board-file/write-file';

/** Work on files that needs no canvas. */
export interface FileJobs {
  readonly readBoardFile: ReadingJob;
  readonly writeBoardFile: WritingJob;
  readonly readClip: ClipJob;
}

export const fileHandlers: Handlers<FileJobs> = {
  readBoardFile: readFile,
  writeBoardFile: writeFile,
  readClip: readClipFor,
};
