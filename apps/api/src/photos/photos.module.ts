import { Module } from '@nestjs/common';
import { HandoffModule } from '../handoff/handoff.module.js';
import { PolicyModule } from '../policy/policy.module.js';
import { PhotosRepository } from './photos.repository.js';
import { PhotosService } from './photos.service.js';

@Module({
  imports: [PolicyModule, HandoffModule],
  providers: [PhotosRepository, PhotosService],
  exports: [PhotosService],
})
export class PhotosModule {}
