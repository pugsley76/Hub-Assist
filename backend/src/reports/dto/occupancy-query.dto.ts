import { IsOptional, IsDateString, IsEnum } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { WorkspaceType } from '../../workspaces/workspace.entity';

export class OccupancyQueryDto {
  @ApiPropertyOptional({
    description: 'Start of the date range (inclusive). ISO 8601 date string.',
    example: '2024-01-01',
  })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({
    description: 'End of the date range (inclusive). ISO 8601 date string.',
    example: '2024-01-31',
  })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({
    description: 'Filter by workspace type.',
    enum: WorkspaceType,
    example: WorkspaceType.HOT_DESK,
  })
  @IsOptional()
  @IsEnum(WorkspaceType)
  workspaceType?: WorkspaceType;
}
