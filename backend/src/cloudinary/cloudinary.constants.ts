/**
 * Centralized Cloudinary transformation constants for profile picture variants.
 *
 * All transformations are applied via Cloudinary URL transformation strings so
 * we upload once and derive every size on-the-fly without extra API calls.
 *
 * Variant dimensions:
 *  - thumbnail : 50×50   – used in comment threads, notification badges, etc.
 *  - avatar    : 200×200 – used in profile cards, nav bars, etc.
 *  - full      : 800×800 – used in profile detail pages, settings, etc.
 *
 * Upload options applied at ingest time:
 *  - gravity: face        – auto-crop centres on detected face
 *  - angle: exif          – corrects orientation from EXIF metadata
 *  - quality: auto        – Cloudinary picks optimal compression
 *  - fetch_format: auto   – serves WebP/AVIF where the browser supports it
 */

export const PROFILE_PICTURE_FOLDER = 'hubassist/profile-pictures';

/** Transformation applied once at upload time (orientation + face detection). */
export const UPLOAD_TRANSFORMATION = {
  gravity: 'face',
  angle: 'exif',
  quality: 'auto',
  fetch_format: 'auto',
} as const;

/** Cloudinary URL transformation segments for each variant. */
export const PROFILE_PICTURE_TRANSFORMATIONS = {
  /** 50×50 thumbnail – smallest variant, face-centred crop. */
  thumbnail: 'c_fill,g_face,h_50,w_50',
  /** 200×200 avatar – standard profile card size. */
  avatar: 'c_fill,g_face,h_200,w_200',
  /** 800×800 full – high-resolution detail view. */
  full: 'c_fill,g_face,h_800,w_800',
} as const;

export type ProfilePictureVariant = keyof typeof PROFILE_PICTURE_TRANSFORMATIONS;

/** Shape stored in the JSONB `profilePictureUrls` column. */
export interface ProfilePictureUrls {
  thumbnail: string;
  avatar: string;
  full: string;
}
