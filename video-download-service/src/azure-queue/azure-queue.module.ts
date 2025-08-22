import { Module } from '@nestjs/common';
import { AzureQueueService } from './azure-queue.service';
import { ConfigModule } from '@nestjs/config';

@Module({
  providers: [AzureQueueService],
  exports: [AzureQueueService],
  imports: [ConfigModule.forRoot()],
})
export class AzureQueueModule {}
