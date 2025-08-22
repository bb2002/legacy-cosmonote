import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ScheduleModule } from '@nestjs/schedule';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AzureQueueModule } from './azure-queue/azure-queue.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Videos } from './models/videos';
import { VideoRequests } from './models/video-requests';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: async (configService: ConfigService) => ({
        type: 'mysql',
        url: configService.get<string>('MYSQL_CONNECTION_STRING'),
        synchronize: true,
        entities: [Videos, VideoRequests],
      }),
    }),
    TypeOrmModule.forFeature([Videos]),
    AzureQueueModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
