import { Injectable, Logger } from '@nestjs/common';
import { AzureQueueService } from './azure-queue/azure-queue.service';
import { randomBytes } from 'crypto';
import { writeFile, mkdir } from 'fs/promises';
import { promisify } from 'util';
import { execFile } from 'child_process';
import { pipeline } from 'stream';
import axios from 'axios';
import * as fs from 'fs';
import puppeteer from 'puppeteer';
import * as path from 'path';
import {
  BlobSASPermissions,
  BlobServiceClient,
  generateBlobSASQueryParameters,
  StorageSharedKeyCredential,
} from '@azure/storage-blob';
import { ConfigService } from '@nestjs/config';
import { SASProtocol } from '@azure/storage-queue';
import VideoStatus from './enums/VideoStatus';
import { EnqueueVideoDownloadDto } from './azure-queue/dtos/EnqueueVideoDownload.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Videos } from './models/videos';
import { Repository } from 'typeorm';
import { addHours } from 'date-fns';

interface ISetTransactionWithErrorParams {
  status: VideoStatus;
  error: string;
}

export interface IDownloadVideoResult {
  blobId: string;
  sasUrl: string;
  duration: number;
}

const execFileAsync = promisify(execFile);
const streamPipeline = promisify(pipeline);

@Injectable()
export class AppService {
  private readonly logger = new Logger(AzureQueueService.name);
  private readonly blobServiceClient: BlobServiceClient;
  private readonly STORAGE_KEY;
  private readonly containerName = 'downloaded-video';

  constructor(
    private readonly configService: ConfigService,
    @InjectRepository(Videos)
    private readonly videosRepository: Repository<Videos>,
  ) {
    this.STORAGE_KEY = this.configService.get('stcosmonote_STORAGE');
    this.blobServiceClient = BlobServiceClient.fromConnectionString(
      this.STORAGE_KEY,
    );
  }

  async trackingMediaUrl(dto: EnqueueVideoDownloadDto) {
    const browser = await puppeteer.launch({
      headless: false,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    let mediaUrl: URL | null = null;

    try {
      const videoUrl = new URL(dto.videoUrl);

      const page = await browser.newPage();
      const context = await page.browserContext();
      await context.setCookie({
        name: 'MoodleSession',
        value: dto.moodleSession,
        domain: videoUrl.hostname,
        path: '/',
        httpOnly: false,
        secure: false,
      });

      await page.setViewport({ width: 1280, height: 768 });
      await page.on('request', (request) => {
        const requestUrl = new URL(request.url());
        const pathname = requestUrl.pathname.toLowerCase();
        if (pathname.endsWith('.ts') || pathname.endsWith('.mp4')) {
          mediaUrl = requestUrl;
        }
      });
      await page.goto(dto.videoUrl);
      await page.waitForNetworkIdle();
      if (mediaUrl !== null) {
        return mediaUrl;
      }

      // 만약 페이지를 열고 즉시 요청하지 않는 미디어의 경우
      await page.mouse.click(640, 384);

      for (let i = 0; i < 10; ++i) {
        await page.waitForNetworkIdle({
          idleTime: 750,
          timeout: 5000,
        });

        if (mediaUrl !== null) {
          return mediaUrl;
        }
      }
    } catch (ex) {
      this.logger.error(ex);
    } finally {
      await browser.close();
    }

    // 미디어 주소를 찾지 못함
    throw new Error();
  }

  async downloadVideo(mediaUrl: URL): Promise<IDownloadVideoResult> {
    const pathname = mediaUrl.pathname;
    const extension = pathname
      .substring(pathname.lastIndexOf('.') + 1)
      .toLowerCase();

    let outputPath: string | null = null;
    switch (extension) {
      case 'ts':
        outputPath = await this.downloadTSMedia(mediaUrl.toString());
        break;
      case 'mp4':
        outputPath = await this.downloadMP4Media(mediaUrl.toString());
        break;
      default:
        throw {
          status: VideoStatus.E_EXTENSION_NOT_SUPPORTED,
          error: '지원하지 않는 확장자 입니다.',
        };
    }

    const duration = await this.getVideoDuration(outputPath);
    const blobId = await this.uploadMP4Blob(outputPath);
    const sasUrl = await this.generateSASUrl(blobId);

    return {
      blobId,
      sasUrl,
      duration,
    };
  }

  async downloadTSMedia(mediaUrl: string): Promise<string> {
    const baseUrl = `${mediaUrl.substring(0, mediaUrl.lastIndexOf('/') + 1)}`;
    const filename = mediaUrl.substring(mediaUrl.lastIndexOf('/') + 1);
    const downloadedSegments: string[] = [];

    let filenameFormat: string = null;
    if (filename.startsWith('media_')) {
      const parts = filename.split('_');
      parts[parts.length - 1] = '{n}.ts';
      filenameFormat = parts.join('_');
    }

    if (filename.startsWith('segment')) {
      const parts = filename.split('-');
      parts[1] = '{n}';
      filenameFormat = parts.join('-');
    }

    if (filenameFormat === null) {
      throw {
        status: VideoStatus.E_FORMAT_NOT_SUPPORTED,
        error: 'filename 이 지원되지 않습니다.',
      };
    }

    const tempDir = path.join('/tmp', this.randomString(6));
    await mkdir(tempDir, { recursive: true });

    let i = 1;
    while (true) {
      const segmentId = filenameFormat.replace('{n}', i++ + '');
      const segmentFilePath = path.join(tempDir, segmentId);

      try {
        const res = await axios.get(baseUrl + segmentId, {
          responseType: 'arraybuffer',
          validateStatus: () => true,
        });

        if (res.status >= 200 && res.status < 300) {
          const buffer = Buffer.from(res.data);
          await writeFile(segmentFilePath, buffer);
          downloadedSegments.push(segmentId);
          continue;
        } else if (res.status >= 400 && res.status < 500) {
          break;
        } else if (res.status >= 500 && res.status < 600) {
          throw {
            status: VideoStatus.E_CDN_SERVER_NETWORK_ERROR,
            error: 'cdn 서버의 네트워크에 문제가 있습니다.',
          };
        }
      } catch (ex) {
        this.logger.error(ex);
        throw {
          status: VideoStatus.E_SERVER_NETWORK_ERROR,
          error: '서버의 네트워크에 문제가 있습니다.',
        };
      }
    }

    const fileListPath = path.join(tempDir, 'filelist.txt');
    await writeFile(
      fileListPath,
      downloadedSegments.map((fullPath) => `file '${fullPath}'`).join('\n'),
      'utf-8',
    );
    const ffmpegPath = path.join(process.cwd(), 'bin', 'ffmpeg');
    const outputPath = path.join(tempDir, 'output.mp4');

    try {
      await execFileAsync(ffmpegPath, [
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        fileListPath,
        '-c',
        'copy',
        outputPath,
      ]);
    } catch (ex) {
      this.logger.error(ex);
      throw {
        status: VideoStatus.E_ENCODING_ERROR,
        error: '동영상 인코딩에 실패했습니다.',
      };
    }

    return outputPath;
  }

  async downloadMP4Media(mediaUrl: string) {
    const tempDir = path.join('/tmp', this.randomString(6));
    await mkdir(tempDir, { recursive: true });
    const outputPath = path.join(tempDir, 'output.mp4');

    try {
      const response = await axios.get(mediaUrl, { responseType: 'stream' });
      await streamPipeline(response.data, fs.createWriteStream(outputPath));
      return outputPath;
    } catch (ex) {
      this.logger.error(ex);
      throw {
        status: VideoStatus.E_SERVER_NETWORK_ERROR,
        error: '서버의 네트워크에 문제가 있습니다.',
      };
    }
  }

  async uploadMP4Blob(mediaPath: string) {
    const fileBuffer = await fs.promises.readFile(mediaPath);
    const containerClient = this.blobServiceClient.getContainerClient(
      this.containerName,
    );
    await containerClient.createIfNotExists();
    const blobName = this.randomString(32);

    const blockBlobClient = containerClient.getBlockBlobClient(blobName);
    await blockBlobClient.uploadData(fileBuffer, {
      blobHTTPHeaders: {
        blobContentType: 'video/mp4',
      },
    });

    return blobName;
  }

  async getVideoDuration(outputPath: string) {
    const ffprobePath = path.join(process.cwd(), 'bin', 'ffprobe');
    try {
      const { stdout } = await execFileAsync(ffprobePath, [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        outputPath,
      ]);

      return parseFloat(stdout.trim());
    } catch (error) {
      this.logger.error(error);
      throw {
        status: VideoStatus.E_FFBROBE_ERROR,
        error: 'ffprobe failed',
      };
    }
  }

  generateSASUrl(blobName: string) {
    const parsed = /AccountName=(.*?);AccountKey=(.*?);/.exec(this.STORAGE_KEY);
    const accountName = parsed[1];
    const accountKey = parsed[2];
    const sharedKeyCredential = new StorageSharedKeyCredential(
      accountName,
      accountKey,
    );

    const sasToken = generateBlobSASQueryParameters(
      {
        containerName: this.containerName,
        blobName,
        permissions: BlobSASPermissions.parse('r'),
        expiresOn: addHours(new Date(), 23),
        protocol: SASProtocol.Https,
      },
      sharedKeyCredential,
    ).toString();
    return `https://${accountName}.blob.core.windows.net/${this.containerName}/${blobName}?${sasToken}`;
  }

  setVideoStatus(videoId: number, status: VideoStatus) {
    return this.videosRepository.update(
      {
        id: videoId,
      },
      {
        status,
      },
    );
  }

  setVideoResultWithError(
    videoId: number,
    params: ISetTransactionWithErrorParams,
  ) {
    return this.videosRepository.update(
      {
        id: videoId,
      },
      {
        status: params.status,
        error: params.error,
      },
    );
  }

  setVideoResultWithSuccess(videoId: number, params: IDownloadVideoResult) {
    return this.videosRepository.update(
      {
        id: videoId,
      },
      {
        blobId: params.blobId,
        sasUrl: params.sasUrl,
        videoDuration: params.duration,
        status: VideoStatus.DONE,
        expiredAt: addHours(new Date(), 22),
      },
    );
  }

  randomString(len: number) {
    return randomBytes(len).toString('hex');
  }
}
