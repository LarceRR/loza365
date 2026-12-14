import { Injectable } from '@nestjs/common';
import { ProfilesRepository } from './profiles.repository.js';

@Injectable()
export class ProfilesService {
  constructor(private readonly profiles: ProfilesRepository) {}

  findById(id: string) {
    return this.profiles.findById(id);
  }
}
