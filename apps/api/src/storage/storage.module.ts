import { Global, Module } from '@nestjs/common';
import { LocalStorageService, StorageService } from './storage.service';
import { PrivateEvidenceStorage } from './private-evidence.storage';

@Global()
@Module({
  providers: [{ provide: StorageService, useClass: LocalStorageService }, PrivateEvidenceStorage],
  exports: [StorageService, PrivateEvidenceStorage],
})
export class StorageModule {}
