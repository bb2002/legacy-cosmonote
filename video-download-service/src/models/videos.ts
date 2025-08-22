import {
  Column,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { VideoRequests } from './video-requests';
import VideoStatus from '../enums/VideoStatus';

@Entity()
export class Videos {
  @PrimaryGeneratedColumn()
  id: number;

  @Index('idx_hashed_video_url')
  @Column({ type: 'varchar', length: 64 })
  hashedVideoUrl: string;

  @Column({ type: 'text' })
  videoName: string;

  @Column({ type: 'text', nullable: true })
  sasUrl?: string;

  @Column({ type: 'text', nullable: true })
  blobId?: string;

  @Column({ type: 'int', nullable: true })
  videoDuration?: number;

  @Column({
    type: 'enum',
    enum: VideoStatus,
    default: VideoStatus.PENDING,
  })
  status: VideoStatus;

  @Column({ type: 'text', nullable: true })
  error?: string;

  @Index('idx_expired_at')
  @Column({ type: 'datetime', default: null, nullable: true })
  expiredAt?: Date;

  @Index('idx_created_at')
  @Column({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @OneToMany(() => VideoRequests, (requests) => requests.video, {
    onDelete: 'CASCADE',
  })
  videoRequests: VideoRequests[];
}
