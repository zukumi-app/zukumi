import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.ts';
import { AccountPicturesController } from './account-pictures.controller.ts';
import { AccountPictures } from './account-pictures.ts';

@Module({
  imports: [IdentityModule],
  controllers: [AccountPicturesController],
  providers: [AccountPictures],
  exports: [AccountPictures],
})
export class AccountPicturesModule {}
