// First, so that no plugin runs before it.
import './only-language';
import { pluginHandlers } from './plugin-jobs';
import { serve } from './serve';

serve(self, pluginHandlers);
