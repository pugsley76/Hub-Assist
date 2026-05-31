import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  UploadedFile,
  Param,
  Body,
  Query,
  UseGuards,
  UseInterceptors,
  Req,
  Inject,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { CacheInterceptor, CacheKey, CacheTTL, CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiResponse,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import { UsersService } from './users.service';
import { FileValidationPipe } from '../common/pipes/file-validation.pipe';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from './user.entity';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';

// ─── Swagger schema helpers ──────────────────────────────────────────────────

/** Inline Swagger schema for the profilePictureUrls JSONB object. */
const profilePictureUrlsSchema = {
  type: 'object',
  description:
    'Multi-resolution profile picture URLs. Serve the smallest variant needed ' +
    'to avoid loading an 800 px image for a 50 px avatar.',
  properties: {
    thumbnail: {
      type: 'string',
      description: '50×50 px – use in comment threads, notification badges.',
      example: 'https://res.cloudinary.com/demo/image/upload/c_fill,g_face,h_50,w_50/hubassist/profile-pictures/abc123',
    },
    avatar: {
      type: 'string',
      description: '200×200 px – use in profile cards, nav bars.',
      example: 'https://res.cloudinary.com/demo/image/upload/c_fill,g_face,h_200,w_200/hubassist/profile-pictures/abc123',
    },
    full: {
      type: 'string',
      description: '800×800 px – use in profile detail pages, settings.',
      example: 'https://res.cloudinary.com/demo/image/upload/c_fill,g_face,h_800,w_800/hubassist/profile-pictures/abc123',
    },
  },
  required: ['thumbnail', 'avatar', 'full'],
};

/** Full user response schema including both the new and legacy picture fields. */
const userResponseSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    firstName: { type: 'string' },
    lastName: { type: 'string' },
    email: { type: 'string', format: 'email' },
    role: { type: 'string', enum: ['admin', 'member', 'staff'] },
    isVerified: { type: 'boolean' },
    isActive: { type: 'boolean' },
    profilePictureUrls: {
      ...profilePictureUrlsSchema,
      nullable: true,
    },
    profilePicture: {
      type: 'string',
      nullable: true,
      deprecated: true,
      description:
        'DEPRECATED – backward-compatible alias for `profilePictureUrls.avatar` (200×200). ' +
        'Will be removed in a future major version. Use `profilePictureUrls` instead.',
    },
    createdAt: { type: 'string', format: 'date-time' },
  },
};

// ─── Controller ─────────────────────────────────────────────────────────────

@ApiTags('users')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller({ version: '1', path: 'users' })
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly cloudinaryService: CloudinaryService,
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
  ) {}

  private userCacheKey(id: string) {
    return `user:${id}`;
  }

  @Get()
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Get all users (admin only, paginated)' })
  @ApiQuery({ name: 'skip', type: Number, required: false, example: 0 })
  @ApiQuery({ name: 'take', type: Number, required: false, example: 10 })
  @ApiResponse({
    status: 200,
    description: 'Users retrieved successfully',
    schema: {
      type: 'object',
      properties: {
        users: { type: 'array', items: userResponseSchema },
        total: { type: 'number' },
      },
    },
  })
  async findAll(@Query('skip') skip: number = 0, @Query('take') take: number = 10) {
    const [users, total] = await this.usersService.findAll(skip, take);
    return { users, total };
  }

  @Post('change-password')
  @ApiOperation({ summary: 'Change own password' })
  @ApiResponse({ status: 200, description: 'Password changed successfully' })
  changePassword(@Req() req: any, @Body() body: { currentPassword: string; newPassword: string }) {
    return this.usersService.changePassword(req.user.sub, body.currentPassword, body.newPassword);
  }

  @Get(':id')
  @UseInterceptors(CacheInterceptor)
  @CacheKey('user')
  @CacheTTL(600) // 10 minutes
  @ApiOperation({ summary: 'Get user by ID' })
  @ApiParam({ name: 'id', type: String, description: 'User ID' })
  @ApiResponse({
    status: 200,
    description: 'User retrieved successfully',
    schema: userResponseSchema,
  })
  findOne(@Param('id') id: string) {
    return this.usersService.findById(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update user' })
  @ApiParam({ name: 'id', type: String, description: 'User ID' })
  @ApiResponse({ status: 200, description: 'User updated successfully', schema: userResponseSchema })
  async update(@Param('id') id: string, @Body() data: any) {
    const result = await this.usersService.update(id, data);
    await this.cacheManager.del(this.userCacheKey(id));
    return result;
  }

  @Patch(':id/role')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Update user role (admin only)' })
  @ApiParam({ name: 'id', type: String, description: 'User ID' })
  @ApiResponse({ status: 200, description: 'User role updated successfully' })
  async updateRole(@Param('id') id: string, @Body('role') role: UserRole) {
    const result = await this.usersService.update(id, { role });
    await this.cacheManager.del(this.userCacheKey(id));
    return result;
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete user (soft delete)' })
  @ApiParam({ name: 'id', type: String, description: 'User ID' })
  @ApiResponse({ status: 200, description: 'User deleted successfully' })
  async delete(@Param('id') id: string) {
    const result = await this.usersService.delete(id);
    await this.cacheManager.del(this.userCacheKey(id));
    return result;
  }

  @Patch(':id/activate')
  @ApiOperation({ summary: 'Activate user' })
  @ApiParam({ name: 'id', type: String, description: 'User ID' })
  @ApiResponse({ status: 200, description: 'User activated successfully' })
  activate(@Param('id') id: string) {
    return this.usersService.update(id, { isActive: true });
  }

  @Patch(':id/deactivate')
  @ApiOperation({ summary: 'Deactivate user' })
  @ApiParam({ name: 'id', type: String, description: 'User ID' })
  @ApiResponse({ status: 200, description: 'User deactivated successfully' })
  deactivate(@Param('id') id: string) {
    return this.usersService.update(id, { isActive: false });
  }

  /**
   * Upload a profile picture.
   *
   * The file is uploaded to Cloudinary once; three variant URLs are derived
   * via Cloudinary URL transformation strings (no extra API calls):
   *  - `thumbnail` 50×50
   *  - `avatar`    200×200
   *  - `full`      800×800
   *
   * Orientation is corrected from EXIF data and the crop is centred on the
   * detected face automatically.
   *
   * The legacy `profilePicture` field is kept in sync with the `avatar` URL
   * for backward compatibility.
   */
  @Post(':id/profile-picture')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
    }),
  )
  @ApiOperation({
    summary: 'Upload profile picture – returns thumbnail, avatar, and full variant URLs',
  })
  @ApiParam({ name: 'id', type: String, description: 'User ID' })
  @ApiResponse({
    status: 200,
    description: 'Profile picture uploaded successfully',
    schema: {
      type: 'object',
      properties: {
        id: { type: 'string', format: 'uuid' },
        profilePictureUrls: profilePictureUrlsSchema,
        profilePicture: {
          type: 'string',
          deprecated: true,
          description: 'DEPRECATED – alias for profilePictureUrls.avatar (200×200).',
        },
      },
    },
  })
  async uploadProfilePicture(
    @Param('id') id: string,
    @UploadedFile(FileValidationPipe) file: Express.Multer.File,
  ) {
    // Upload once → derive all three variant URLs
    const urls = await this.cloudinaryService.uploadProfilePicture(file);
    const result = await this.usersService.updateProfilePicture(id, urls);
    await this.cacheManager.del(this.userCacheKey(id));
    return result;
  }
}
