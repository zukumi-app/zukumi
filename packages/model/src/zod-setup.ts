import { z } from 'zod';

// Zod would otherwise try to compile code, which a strict content security policy reports. It reads
// the setting when a schema is created, so every entry point imports this module first.
z.config({ jitless: true });
