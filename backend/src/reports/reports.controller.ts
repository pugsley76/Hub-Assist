import { Controller, Get, Query, Res, UseGuards, Inject } from '@nestjs/common';
import { Response } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiQuery,
  ApiResponse,
  ApiProduces,
} from '@nestjs/swagger';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';
import { ReportsService, RevenueReport, OccupancyReport } from './reports.service';
import { RevenueQueryDto } from './dto/revenue-query.dto';
import { OccupancyQueryDto } from './dto/occupancy-query.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../users/user.entity';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { WorkspaceType } from '../workspaces/workspace.entity';
import { BookingStatus } from '../bookings/booking.entity';

/** Cache TTL for report results: 5 minutes (ms). */
const REPORT_CACHE_TTL_MS = 5 * 60 * 1000;

// ─── Swagger schema helpers ──────────────────────────────────────────────────

const revenuePeriodSchema = {
  type: 'object',
  properties: {
    period: {
      type: 'string',
      description: 'Period label. Format depends on groupBy: YYYY-MM-DD | YYYY-Www | YYYY-MM.',
      example: '2024-01-15',
    },
    totalRevenue: { type: 'number', example: 1250.0 },
    bookingCount: { type: 'integer', example: 8 },
  },
};

const revenueReportSchema = {
  type: 'object',
  properties: {
    startDate: { type: 'string', nullable: true, example: '2024-01-01' },
    endDate: { type: 'string', nullable: true, example: '2024-01-31' },
    workspaceType: {
      type: 'string',
      nullable: true,
      enum: Object.values(WorkspaceType),
      example: null,
    },
    status: {
      type: 'string',
      nullable: true,
      enum: Object.values(BookingStatus),
      example: null,
    },
    groupBy: { type: 'string', enum: ['day', 'week', 'month'], example: 'day' },
    totalRevenue: { type: 'number', example: 15000.0 },
    totalBookings: { type: 'integer', example: 120 },
    periods: { type: 'array', items: revenuePeriodSchema },
  },
};

const occupancyRowSchema = {
  type: 'object',
  properties: {
    workspaceId: { type: 'string', format: 'uuid' },
    workspaceName: { type: 'string', example: 'Hot Desk A' },
    workspaceType: { type: 'string', enum: Object.values(WorkspaceType) },
    capacity: { type: 'integer', example: 10 },
    confirmedBookings: { type: 'integer', example: 7 },
    utilizationPct: { type: 'number', example: 70.0 },
  },
};

const occupancyReportSchema = {
  type: 'object',
  properties: {
    startDate: { type: 'string', nullable: true, example: '2024-01-01' },
    endDate: { type: 'string', nullable: true, example: '2024-01-31' },
    workspaceType: { type: 'string', nullable: true, enum: Object.values(WorkspaceType) },
    workspaces: { type: 'array', items: occupancyRowSchema },
  },
};

// ─── Controller ──────────────────────────────────────────────────────────────

@ApiTags('admin / reports')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller({ version: '1', path: 'admin/reports' })
export class ReportsController {
  constructor(
    private readonly reportsService: ReportsService,
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
  ) {}

  // ── Revenue JSON ────────────────────────────────────────────────────────────

  /**
   * GET /admin/reports/revenue
   *
   * Returns aggregated revenue data filterable by date range, workspace type,
   * and booking status. Results are cached for 5 minutes to handle frequent
   * admin dashboard refreshes without hammering the database.
   *
   * Security: admin-only via @Roles(UserRole.ADMIN) + RolesGuard.
   * Performance: uses indexed date range filters (booking.startTime index).
   */
  @Get('revenue')
  @ApiOperation({
    summary: 'Aggregated revenue report (admin only)',
    description:
      'Returns daily/weekly/monthly revenue aggregations. ' +
      'Results are cached for 5 minutes. ' +
      'All filters are applied at the database level using indexed columns.',
  })
  @ApiQuery({ name: 'startDate', required: false, example: '2024-01-01', description: 'ISO 8601 date – start of range (inclusive).' })
  @ApiQuery({ name: 'endDate', required: false, example: '2024-01-31', description: 'ISO 8601 date – end of range (inclusive).' })
  @ApiQuery({ name: 'workspaceType', required: false, enum: WorkspaceType, description: 'Filter by workspace type.' })
  @ApiQuery({ name: 'status', required: false, enum: BookingStatus, description: 'Filter by booking status.' })
  @ApiQuery({ name: 'groupBy', required: false, enum: ['day', 'week', 'month'], description: 'Aggregation granularity. Default: day.' })
  @ApiResponse({ status: 200, description: 'Revenue report', schema: revenueReportSchema })
  @ApiResponse({ status: 403, description: 'Forbidden – admin role required.' })
  async getRevenue(@Query() query: RevenueQueryDto): Promise<RevenueReport> {
    const cacheKey = `reports:revenue:${JSON.stringify(query)}`;
    const cached = await this.cacheManager.get<RevenueReport>(cacheKey);
    if (cached) return cached;

    const report = await this.reportsService.getRevenue(query);
    await this.cacheManager.set(cacheKey, report, REPORT_CACHE_TTL_MS);
    return report;
  }

  // ── Revenue CSV export ──────────────────────────────────────────────────────

  /**
   * GET /admin/reports/revenue/export
   *
   * Streams a CSV file with the same filters as the JSON endpoint.
   * The response includes a Content-Disposition header so browsers trigger
   * a file download automatically.
   *
   * Security: admin-only.
   */
  @Get('revenue/export')
  @ApiProduces('text/csv')
  @ApiOperation({
    summary: 'Export revenue report as CSV (admin only)',
    description:
      'Accepts the same query parameters as GET /admin/reports/revenue. ' +
      'Returns a streamed CSV file with Content-Disposition: attachment.',
  })
  @ApiQuery({ name: 'startDate', required: false, example: '2024-01-01' })
  @ApiQuery({ name: 'endDate', required: false, example: '2024-01-31' })
  @ApiQuery({ name: 'workspaceType', required: false, enum: WorkspaceType })
  @ApiQuery({ name: 'status', required: false, enum: BookingStatus })
  @ApiQuery({ name: 'groupBy', required: false, enum: ['day', 'week', 'month'] })
  @ApiResponse({ status: 200, description: 'CSV file download', content: { 'text/csv': {} } })
  @ApiResponse({ status: 403, description: 'Forbidden – admin role required.' })
  async exportRevenueCsv(
    @Query() query: RevenueQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const report = await this.reportsService.getRevenue(query);
    const csv = this.reportsService.buildRevenueCsv(report);

    const filename = `revenue-report-${Date.now()}.csv`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(csv);
  }

  // ── Occupancy ───────────────────────────────────────────────────────────────

  /**
   * GET /admin/reports/occupancy
   *
   * Returns workspace utilisation percentages over the requested period.
   * Utilisation = confirmed bookings / workspace capacity × 100.
   *
   * Security: admin-only.
   */
  @Get('occupancy')
  @ApiOperation({
    summary: 'Workspace occupancy / utilisation report (admin only)',
    description:
      'Returns utilisation percentages per workspace for the given date range. ' +
      'Results are cached for 5 minutes.',
  })
  @ApiQuery({ name: 'startDate', required: false, example: '2024-01-01' })
  @ApiQuery({ name: 'endDate', required: false, example: '2024-01-31' })
  @ApiQuery({ name: 'workspaceType', required: false, enum: WorkspaceType })
  @ApiResponse({ status: 200, description: 'Occupancy report', schema: occupancyReportSchema })
  @ApiResponse({ status: 403, description: 'Forbidden – admin role required.' })
  async getOccupancy(@Query() query: OccupancyQueryDto): Promise<OccupancyReport> {
    const cacheKey = `reports:occupancy:${JSON.stringify(query)}`;
    const cached = await this.cacheManager.get<OccupancyReport>(cacheKey);
    if (cached) return cached;

    const report = await this.reportsService.getOccupancy(query);
    await this.cacheManager.set(cacheKey, report, REPORT_CACHE_TTL_MS);
    return report;
  }
}
