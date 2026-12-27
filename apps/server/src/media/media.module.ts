import { type DynamicModule, Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { IMAGE_CLEANER, MEDIA_STORE } from '../tokens.ts';
import { WithheldPartsModule } from '../withheld/withheld-parts.module.ts';
import { DirectoryStore } from './media-store.ts';
import { MediaController } from './media.controller.ts';
import { Media } from './media.ts';
import { ProcessCleaner } from './process-cleaner.ts';
import { StorageUsage } from './storage-usage.ts';

@Module({})
export class MediaModule {
  /** Fails at the start if the directory cannot be used, and not with the first picture. */
  static with(directory: string): DynamicModule {
    return {
      module: MediaModule,
      // Only the application knows the directory, so other modules cannot import it by themselves.
      global: true,
      imports: [AccessModule, BusModule, IdentityModule, WithheldPartsModule],
      controllers: [MediaController],
      providers: [
        Media,
        StorageUsage,
        { provide: IMAGE_CLEANER, useValue: new ProcessCleaner() },
        {
          provide: MEDIA_STORE,
          useFactory: async () => {
            const store = new DirectoryStore(directory);
            await store.check();
            return store;
          },
        },
      ],
      exports: [Media],
    };
  }
}
