import { Controller } from '@nestjs/common';
import { AppService, IDownloadVideoResult } from './app.service';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AzureQueueService } from './azure-queue/azure-queue.service';
import VideoStatus from './enums/VideoStatus';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly azureQueueService: AzureQueueService,
  ) {}

  @Cron(CronExpression.EVERY_SECOND)
  async handleMessage() {
    const dto = await this.azureQueueService.popRequestVideoDownload();
    if (dto !== null) {
      this.appService
        .setVideoStatus(dto.videoId, VideoStatus.RUNNING)
        .then(() => this.appService.trackingMediaUrl(dto))
        .then((url) =>
          this.appService
            .downloadVideo(url)
            .then((data: IDownloadVideoResult) =>
              this.appService.setVideoResultWithSuccess(dto.videoId, data),
            )
            .catch((ex) =>
              this.appService.setVideoResultWithError(dto.videoId, {
                status: ex?.status ?? VideoStatus.E_UNKNOWN_ERROR,
                error: ex?.error ?? 'Unknown error',
              }),
            ),
        )
        .catch(() => {
          return this.appService.setVideoResultWithError(dto.videoId, {
            status: VideoStatus.E_MEDIA_SOURCE_TRACKING_FAILED,
            error: 'source not found',
          });
        });
    }
  }
}
