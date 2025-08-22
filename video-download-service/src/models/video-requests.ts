import { Column, Entity, Index, ManyToOne, PrimaryColumn } from 'typeorm';
import { Videos } from './videos';

@Entity()
export class VideoRequests {
  @PrimaryColumn({ type: 'varchar', length: 36, unique: true })
  id: string;

  @Column({ type: 'text' })
  hashedIPAddress: string;

  @Index('idx_email')
  @Column({ type: 'varchar', length: 255, nullable: true })
  email?: string;

  @ManyToOne(() => Videos, (video) => video.videoRequests, {
    onDelete: 'CASCADE',
    eager: true,
  })
  video: Videos;

  @Index('idx_created_at')
  @Column({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;
}
