import { fileHandlers } from './file-jobs';
import { serve } from './serve';

serve(self, fileHandlers);
