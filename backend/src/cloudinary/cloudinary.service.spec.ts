import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { CloudinaryService } from './cloudinary.service';
import { PROFILE_PICTURE_TRANSFORMATIONS } from './cloudinary.constants';

// ─── Mock cloudinary uploader ────────────────────────────────────────────────
const mockUploadStream = jest.fn();

jest.mock('cloudinary', () => ({
  v2: {
    config: jest.fn(),
    uploader: {
      upload_stream: (...args: any[]) => mockUploadStream(...args),
    },
  },
}));

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeConfigService(cloudName = 'test-cloud'): ConfigService {
  return {
    get: (key: string) => {
      const map: Record<string, string> = {
        CLOUDINARY_CLOUD_NAME: cloudName,
        CLOUDINARY_API_KEY: 'test-key',
        CLOUDINARY_API_SECRET: 'test-secret',
      };
      return map[key];
    },
  } as unknown as ConfigService;
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('CloudinaryService', () => {
  let service: CloudinaryService;
  const CLOUD_NAME = 'test-cloud';
  const PUBLIC_ID = 'hubassist/profile-pictures/abc123';

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CloudinaryService,
        { provide: ConfigService, useValue: makeConfigService(CLOUD_NAME) },
      ],
    }).compile();

    service = module.get<CloudinaryService>(CloudinaryService);
  });

  afterEach(() => jest.clearAllMocks());

  // ── buildVariantUrls ────────────────────────────────────────────────────────

  describe('buildVariantUrls()', () => {
    it('returns an object with thumbnail, avatar, and full keys', () => {
      const urls = service.buildVariantUrls(PUBLIC_ID);
      expect(urls).toHaveProperty('thumbnail');
      expect(urls).toHaveProperty('avatar');
      expect(urls).toHaveProperty('full');
    });

    it('thumbnail URL contains the correct transformation segment', () => {
      const { thumbnail } = service.buildVariantUrls(PUBLIC_ID);
      expect(thumbnail).toContain(PROFILE_PICTURE_TRANSFORMATIONS.thumbnail);
    });

    it('avatar URL contains the correct transformation segment', () => {
      const { avatar } = service.buildVariantUrls(PUBLIC_ID);
      expect(avatar).toContain(PROFILE_PICTURE_TRANSFORMATIONS.avatar);
    });

    it('full URL contains the correct transformation segment', () => {
      const { full } = service.buildVariantUrls(PUBLIC_ID);
      expect(full).toContain(PROFILE_PICTURE_TRANSFORMATIONS.full);
    });

    it('all URLs include the cloud name', () => {
      const urls = service.buildVariantUrls(PUBLIC_ID);
      for (const url of Object.values(urls)) {
        expect(url).toContain(CLOUD_NAME);
      }
    });

    it('all URLs include the public ID', () => {
      const urls = service.buildVariantUrls(PUBLIC_ID);
      for (const url of Object.values(urls)) {
        expect(url).toContain(PUBLIC_ID);
      }
    });

    it('thumbnail URL encodes 50×50 dimensions', () => {
      const { thumbnail } = service.buildVariantUrls(PUBLIC_ID);
      expect(thumbnail).toContain('h_50');
      expect(thumbnail).toContain('w_50');
    });

    it('avatar URL encodes 200×200 dimensions', () => {
      const { avatar } = service.buildVariantUrls(PUBLIC_ID);
      expect(avatar).toContain('h_200');
      expect(avatar).toContain('w_200');
    });

    it('full URL encodes 800×800 dimensions', () => {
      const { full } = service.buildVariantUrls(PUBLIC_ID);
      expect(full).toContain('h_800');
      expect(full).toContain('w_800');
    });

    it('all URLs use face-centred crop (g_face)', () => {
      const urls = service.buildVariantUrls(PUBLIC_ID);
      for (const url of Object.values(urls)) {
        expect(url).toContain('g_face');
      }
    });

    it('all URLs use fill crop mode (c_fill)', () => {
      const urls = service.buildVariantUrls(PUBLIC_ID);
      for (const url of Object.values(urls)) {
        expect(url).toContain('c_fill');
      }
    });

    it('URLs are valid HTTPS Cloudinary URLs', () => {
      const urls = service.buildVariantUrls(PUBLIC_ID);
      for (const url of Object.values(urls)) {
        expect(url).toMatch(/^https:\/\/res\.cloudinary\.com\//);
      }
    });

    it('three variants produce three distinct URLs', () => {
      const { thumbnail, avatar, full } = service.buildVariantUrls(PUBLIC_ID);
      expect(thumbnail).not.toBe(avatar);
      expect(avatar).not.toBe(full);
      expect(thumbnail).not.toBe(full);
    });
  });

  // ── uploadProfilePicture ────────────────────────────────────────────────────

  describe('uploadProfilePicture()', () => {
    const fakeFile = {
      buffer: Buffer.from('fake-image-data'),
      mimetype: 'image/jpeg',
      originalname: 'photo.jpg',
    } as Express.Multer.File;

    it('calls upload_stream and returns variant URLs on success', async () => {
      // Simulate Cloudinary calling the callback with a result
      mockUploadStream.mockImplementation((_opts: any, cb: any) => {
        const writable = {
          end: () => cb(null, { public_id: PUBLIC_ID, secure_url: 'https://example.com/img' }),
        };
        return writable;
      });

      const urls = await service.uploadProfilePicture(fakeFile);

      expect(urls).toHaveProperty('thumbnail');
      expect(urls).toHaveProperty('avatar');
      expect(urls).toHaveProperty('full');
      expect(urls.thumbnail).toContain('h_50');
      expect(urls.avatar).toContain('h_200');
      expect(urls.full).toContain('h_800');
    });

    it('rejects when Cloudinary returns an error', async () => {
      mockUploadStream.mockImplementation((_opts: any, cb: any) => {
        const writable = { end: () => cb(new Error('Cloudinary upload failed'), null) };
        return writable;
      });

      await expect(service.uploadProfilePicture(fakeFile)).rejects.toThrow(
        'Cloudinary upload failed',
      );
    });
  });
});
