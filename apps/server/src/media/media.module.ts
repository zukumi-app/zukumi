import { type DynamicModule, Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { IMAGE_CLEANER, madeFor, MEDIA_STORE, valueFor } from '../tokens.ts';
import { WithheldPartsModule } from '../withheld/withheld-parts.module.ts';
import { DirectoryStore } from './media-store.ts';
import { MediaController } from './media.controller.ts';
import { Media, mediaNeeds } from './media.ts';
import { ProcessCleaner } from './process-cleaner.ts';
import { SocketCleaner } from './socket-cleaner.ts';
import { StorageUsage } from './storage-usage.ts';

@Module({})
export class MediaModule {
  /** Fails at the start if the directory cannot be used, and not with the first picture. */
  static with(directory: string, pictureSocket?: string): DynamicModule {
    const cleaner =
      pictureSocket === undefined ? new ProcessCleaner() : new SocketCleaner(pictureSocket);
    return {
      module: MediaModule,
      // Only the application knows the directory, so other modules cannot import it by themselves.
      global: true,
      imports: [AccessModule, BusModule, IdentityModule, WithheldPartsModule],
      controllers: [MediaController],
      providers: [
        mediaNeeds,
        Media,
        StorageUsage,
        valueFor(IMAGE_CLEANER, cleaner),
        madeFor(MEDIA_STORE, async () => {
          const store = new DirectoryStore(directory);
          await store.check();
          return store;
        }),
      ],
      exports: [Media],
    };
  }
}
