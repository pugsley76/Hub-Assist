import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary } from 'cloudinary';
import {
  PROFILE_PICTURE_FOLDER,
  PROFILE_PICTURE_TRANSFORMATIONS,
  UPLOAD_TRANSFORMATION,
  ProfilePictureUrls,
} from './cloudinary.constants';

@Injectable()
export class CloudinaryService {
  constructor(private configService: ConfigService) {
    cloudinary.config({
      cloud_name: this.configService.get('CLOUDINARY_CLOUD_NAME'),
      api_key: this.configService.get('CLOUDINARY_API_KEY'),
      api_secret: this.configService.get('CLOUDINARY_API_SECRET'),
    });
  }

  /**
   * Upload a file to Cloudinary and return the raw secure URL.
   * @deprecated Use `uploadProfilePicture` for user profile images.
   */
  async uploadImage(file: Express.Multer.File): Promise<string> {
    return new Promise((resolve, reject) => {
      const upload = cloudinary.uploader.upload_stream(
        { folder: PROFILE_PICTURE_FOLDER },
        (error: any, result: any) => {
          if (error) reject(error);
          else resolve(result?.secure_url || '');
        },
      );
      upload.end(file.buffer);
    });
  }

  /**
   * Upload a profile picture once and derive three variant URLs via Cloudinary
   * URL transformation strings (no extra API calls).
   *
   * Transformations applied at ingest:
   *  - `gravity: face`  – auto-crop centres on detected face
   *  - `angle: exif`    – corrects orientation from EXIF metadata
   *  - `quality: auto`  – Cloudinary picks optimal compression
   *  - `fetch_format: auto` – serves WebP/AVIF where supported
   *
   * @returns `ProfilePictureUrls` with `thumbnail`, `avatar`, and `full` keys.
   */
  async uploadProfilePicture(file: Express.Multer.File): Promise<ProfilePictureUrls> {
    const publicId = await this.uploadRaw(file);
    return this.buildVariantUrls(publicId);
  }

  /**
   * Build variant URLs from an existing Cloudinary public ID.
   * Useful for re-generating URLs without re-uploading.
   */
  buildVariantUrls(publicId: string): ProfilePictureUrls {
    const cloudName = this.configService.get<string>('CLOUDINARY_CLOUD_NAME');

    const makeUrl = (transformation: string): string =>
      `https://res.cloudinary.com/${cloudName}/image/upload/${transformation}/${publicId}`;

    return {
      thumbnail: makeUrl(PROFILE_PICTURE_TRANSFORMATIONS.thumbnail),
      avatar: makeUrl(PROFILE_PICTURE_TRANSFORMATIONS.avatar),
      full: makeUrl(PROFILE_PICTURE_TRANSFORMATIONS.full),
    };
  }

  // ─── Private helpers ────────────────────────────────────────────────────────

  /**
   * Upload the raw buffer to Cloudinary with orientation correction and face
   * detection, then return the `public_id` for URL derivation.
   */
  private uploadRaw(file: Express.Multer.File): Promise<string> {
    return new Promise((resolve, reject) => {
      const upload = cloudinary.uploader.upload_stream(
        {
          folder: PROFILE_PICTURE_FOLDER,
          transformation: [UPLOAD_TRANSFORMATION],
          resource_type: 'image',
        },
        (error: any, result: any) => {
          if (error) reject(error);
          else resolve(result?.public_id || '');
        },
      );
      upload.end(file.buffer);
    });
  }
}
