import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';
import { UploadProfilePictureProvider } from './upload-profile-picture.provider';
import { User } from '../user.entity';
import { ProfilePictureUrls } from '../../cloudinary/cloudinary.constants';

// ─── Helpers ─────────────────────────────────────────────────────────────────

const VARIANT_URLS: ProfilePictureUrls = {
  thumbnail: 'https://res.cloudinary.com/demo/image/upload/c_fill,g_face,h_50,w_50/pub/id',
  avatar: 'https://res.cloudinary.com/demo/image/upload/c_fill,g_face,h_200,w_200/pub/id',
  full: 'https://res.cloudinary.com/demo/image/upload/c_fill,g_face,h_800,w_800/pub/id',
};

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-uuid-1',
    email: 'test@example.com',
    passwordHash: 'hash',
    role: 'member' as any,
    isVerified: true,
    isActive: true,
    createdAt: new Date(),
    ...overrides,
  } as User;
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('UploadProfilePictureProvider', () => {
  let provider: UploadProfilePictureProvider;
  let mockFindOne: jest.Mock;
  let mockSave: jest.Mock;

  beforeEach(async () => {
    mockFindOne = jest.fn();
    mockSave = jest.fn((user: User) => Promise.resolve(user));

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UploadProfilePictureProvider,
        {
          provide: getRepositoryToken(User),
          useValue: { findOne: mockFindOne, save: mockSave },
        },
      ],
    }).compile();

    provider = module.get<UploadProfilePictureProvider>(UploadProfilePictureProvider);
  });

  afterEach(() => jest.clearAllMocks());

  // ── Happy path ──────────────────────────────────────────────────────────────

  it('persists all three variant URLs on the user record', async () => {
    const user = makeUser();
    mockFindOne.mockResolvedValue(user);

    const result = await provider.execute(user.id, VARIANT_URLS);

    expect(result.profilePictureUrls).toEqual(VARIANT_URLS);
  });

  it('sets the legacy profilePicture field to the avatar URL (backward compat)', async () => {
    const user = makeUser();
    mockFindOne.mockResolvedValue(user);

    const result = await provider.execute(user.id, VARIANT_URLS);

    expect(result.profilePicture).toBe(VARIANT_URLS.avatar);
  });

  it('calls repository.save with the updated user', async () => {
    const user = makeUser();
    mockFindOne.mockResolvedValue(user);

    await provider.execute(user.id, VARIANT_URLS);

    expect(mockSave).toHaveBeenCalledTimes(1);
    const savedUser: User = mockSave.mock.calls[0][0];
    expect(savedUser.profilePictureUrls).toEqual(VARIANT_URLS);
    expect(savedUser.profilePicture).toBe(VARIANT_URLS.avatar);
  });

  it('thumbnail URL is stored correctly', async () => {
    const user = makeUser();
    mockFindOne.mockResolvedValue(user);

    const result = await provider.execute(user.id, VARIANT_URLS);

    expect(result.profilePictureUrls?.thumbnail).toBe(VARIANT_URLS.thumbnail);
    expect(result.profilePictureUrls?.thumbnail).toContain('h_50');
  });

  it('avatar URL is stored correctly', async () => {
    const user = makeUser();
    mockFindOne.mockResolvedValue(user);

    const result = await provider.execute(user.id, VARIANT_URLS);

    expect(result.profilePictureUrls?.avatar).toBe(VARIANT_URLS.avatar);
    expect(result.profilePictureUrls?.avatar).toContain('h_200');
  });

  it('full URL is stored correctly', async () => {
    const user = makeUser();
    mockFindOne.mockResolvedValue(user);

    const result = await provider.execute(user.id, VARIANT_URLS);

    expect(result.profilePictureUrls?.full).toBe(VARIANT_URLS.full);
    expect(result.profilePictureUrls?.full).toContain('h_800');
  });

  // ── Error path ──────────────────────────────────────────────────────────────

  it('throws NotFoundException when user does not exist', async () => {
    mockFindOne.mockResolvedValue(null);

    await expect(provider.execute('non-existent-id', VARIANT_URLS)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('does not call save when user is not found', async () => {
    mockFindOne.mockResolvedValue(null);

    await expect(provider.execute('non-existent-id', VARIANT_URLS)).rejects.toThrow();
    expect(mockSave).not.toHaveBeenCalled();
  });
});
