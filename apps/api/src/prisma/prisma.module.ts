import { Global, Module } from '@nestjs/common';
import { PrismaService } from '../prisma.service';

/**
 * Single, application-wide PrismaService. Importing this module once in
 * AppModule gives every feature module the same client and connection pool.
 */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
