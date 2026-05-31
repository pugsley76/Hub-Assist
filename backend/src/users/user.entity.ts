import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, DeleteDateColumn } from 'typeorm';
import { ProfilePictureUrls } from '../cloudinary/cloudinary.constants';

export enum UserRole {
  ADMIN = 'admin',
  MEMBER = 'member',
  STAFF = 'staff',
}

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ nullable: true })
  firstName?: string;

  @Column({ nullable: true })
  lastName?: string;

  @Column({ unique: true })
  email!: string;

  @Column()
  passwordHash!: string;

  @Column({ type: 'enum', enum: UserRole, default: UserRole.MEMBER })
  role!: UserRole;

  @Column({ nullable: true })
  stellarPublicKey?: string;

  // OTP fields for verification and password reset
  @Column({ nullable: true })
  otp?: string;

  @Column({ type: 'timestamp', nullable: true })
  otpExpiry?: Date;

  @Column({ default: false })
  isVerified: boolean;

  @Column({ default: true })
  isActive: boolean;

  /**
   * @deprecated Use `profilePictureUrls` instead.
   * Kept for backward-compatibility; returns the `avatar` variant URL when set.
   * Will be removed in a future major version.
   */
  @Column({ nullable: true })
  profilePicture?: string;

  /**
   * JSONB object storing three Cloudinary variant URLs:
   *  - `thumbnail` – 50×50  (comment threads, badges)
   *  - `avatar`    – 200×200 (profile cards, nav bars)
   *  - `full`      – 800×800 (profile detail pages)
   */
  @Column({ type: 'jsonb', nullable: true })
  profilePictureUrls?: ProfilePictureUrls;

  @CreateDateColumn()
  createdAt!: Date;

  @DeleteDateColumn({ nullable: true })
  deletedAt?: Date;
}
