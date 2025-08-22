import { QueueClient } from '@azure/storage-queue';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validateOrReject } from 'class-validator';
import { EnqueueVideoDownloadDto } from './dtos/EnqueueVideoDownload.dto';

@Injectable()
export class AzureQueueService {
  private readonly logger = new Logger(AzureQueueService.name);
  private queueClient: QueueClient;

  constructor(private readonly configService: ConfigService) {
    const STORAGE_KEY = this.configService.get('stcosmonote_STORAGE');
    this.queueClient = new QueueClient(STORAGE_KEY, 'video-download-queue');
  }

  async popRequestVideoDownload() {
    try {
      const res = await this.queueClient.receiveMessages({
        numberOfMessages: 1,
      });

      if (res.receivedMessageItems.length !== 1) {
        return null;
      }

      const message = res.receivedMessageItems[0];
      await this.queueClient.deleteMessage(
        message.messageId,
        message.popReceipt,
      );

      const dto = plainToInstance(
        EnqueueVideoDownloadDto,
        JSON.parse(message.messageText),
      );
      await validateOrReject(dto);

      return dto;
    } catch (ex) {
      this.logger.error(ex);
      return null;
    }
  }
}
