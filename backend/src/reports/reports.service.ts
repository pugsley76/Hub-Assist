import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Booking, BookingStatus } from '../bookings/booking.entity';
import { Workspace, WorkspaceType } from '../workspaces/workspace.entity';
import { RevenueQueryDto, GroupBy } from './dto/revenue-query.dto';
import { OccupancyQueryDto } from './dto/occupancy-query.dto';

// ─── Response shapes ──────────────────────────────────────────────────────────

export interface RevenuePeriod {
  period: string;
  totalRevenue: number;
  bookingCount: number;
}

export interface RevenueReport {
  startDate: string | null;
  endDate: string | null;
  workspaceType: WorkspaceType | null;
  status: BookingStatus | null;
  groupBy: GroupBy;
  totalRevenue: number;
  totalBookings: number;
  periods: RevenuePeriod[];
}

export interface OccupancyRow {
  workspaceId: string;
  workspaceName: string;
  workspaceType: WorkspaceType;
  capacity: number;
  confirmedBookings: number;
  utilizationPct: number;
}

export interface OccupancyReport {
  startDate: string | null;
  endDate: string | null;
  workspaceType: WorkspaceType | null;
  workspaces: OccupancyRow[];
}

// ─── Service ─────────────────────────────────────────────────────────────────

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(Booking) private bookingRepo: Repository<Booking>,
    @InjectRepository(Workspace) private workspaceRepo: Repository<Workspace>,
  ) {}

  // ── Revenue ─────────────────────────────────────────────────────────────────

  /**
   * Aggregate revenue data using database-level GROUP BY + SUM.
   * All filters are pushed into the WHERE clause so no full table scans occur;
   * the existing composite index on (workspaceId, startTime, endTime) is used
   * when a date range is supplied.
   */
  async getRevenue(query: RevenueQueryDto): Promise<RevenueReport> {
    const { startDate, endDate, workspaceType, status, groupBy = 'day' } = query;

    const truncExpr = this.truncExpression(groupBy);

    const qb = this.bookingRepo
      .createQueryBuilder('booking')
      .innerJoin('booking.workspace', 'workspace')
      .select(truncExpr, 'period')
      .addSelect('SUM(booking.totalAmount)', 'totalRevenue')
      .addSelect('COUNT(booking.id)', 'bookingCount')
      .groupBy(truncExpr)
      .orderBy(truncExpr, 'ASC');

    this.applyDateFilter(qb, startDate, endDate);

    if (workspaceType) {
      qb.andWhere('workspace.type = :workspaceType', { workspaceType });
    }

    if (status) {
      qb.andWhere('booking.status = :status', { status });
    }

    const rows: Array<{ period: string; totalRevenue: string; bookingCount: string }> =
      await qb.getRawMany();

    const periods: RevenuePeriod[] = rows.map((r) => ({
      period: r.period,
      totalRevenue: parseFloat(r.totalRevenue) || 0,
      bookingCount: parseInt(r.bookingCount, 10) || 0,
    }));

    const totalRevenue = periods.reduce((sum, p) => sum + p.totalRevenue, 0);
    const totalBookings = periods.reduce((sum, p) => sum + p.bookingCount, 0);

    return {
      startDate: startDate ?? null,
      endDate: endDate ?? null,
      workspaceType: workspaceType ?? null,
      status: status ?? null,
      groupBy,
      totalRevenue: parseFloat(totalRevenue.toFixed(2)),
      totalBookings,
      periods,
    };
  }

  // ── Occupancy ───────────────────────────────────────────────────────────────

  /**
   * Workspace utilisation percentages over a date range.
   * Utilisation = confirmed bookings in period / workspace capacity × 100.
   */
  async getOccupancy(query: OccupancyQueryDto): Promise<OccupancyReport> {
    const { startDate, endDate, workspaceType } = query;

    const wsQb = this.workspaceRepo
      .createQueryBuilder('workspace')
      .where('workspace.isActive = true');

    if (workspaceType) {
      wsQb.andWhere('workspace.type = :workspaceType', { workspaceType });
    }

    const workspaces = await wsQb.getMany();

    const rows: OccupancyRow[] = await Promise.all(
      workspaces.map(async (ws) => {
        const bQb = this.bookingRepo
          .createQueryBuilder('booking')
          .where('booking.workspaceId = :wsId', { wsId: ws.id })
          .andWhere('booking.status = :status', { status: BookingStatus.CONFIRMED });

        this.applyDateFilter(bQb, startDate, endDate);

        const confirmedBookings = await bQb.getCount();
        const utilizationPct =
          ws.capacity > 0
            ? Math.min(100, parseFloat(((confirmedBookings / ws.capacity) * 100).toFixed(1)))
            : 0;

        return {
          workspaceId: ws.id,
          workspaceName: ws.name,
          workspaceType: ws.type,
          capacity: ws.capacity,
          confirmedBookings,
          utilizationPct,
        };
      }),
    );

    return {
      startDate: startDate ?? null,
      endDate: endDate ?? null,
      workspaceType: workspaceType ?? null,
      workspaces: rows,
    };
  }

  // ── CSV helpers ─────────────────────────────────────────────────────────────

  /**
   * Build a CSV string from a revenue report.
   * Returns headers + one row per period.
   */
  buildRevenueCsv(report: RevenueReport): string {
    const lines: string[] = [
      // Metadata header block
      `# Revenue Report`,
      `# Generated: ${new Date().toISOString()}`,
      `# Start Date: ${report.startDate ?? 'all time'}`,
      `# End Date: ${report.endDate ?? 'all time'}`,
      `# Workspace Type: ${report.workspaceType ?? 'all'}`,
      `# Status: ${report.status ?? 'all'}`,
      `# Group By: ${report.groupBy}`,
      `# Total Revenue: ${report.totalRevenue}`,
      `# Total Bookings: ${report.totalBookings}`,
      '',
      // Column headers
      'period,totalRevenue,bookingCount',
      // Data rows
      ...report.periods.map(
        (p) => `${this.csvEscape(p.period)},${p.totalRevenue},${p.bookingCount}`,
      ),
    ];

    return lines.join('\r\n');
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  /**
   * Returns the SQL DATE_TRUNC expression for the requested groupBy granularity.
   * Formatted as YYYY-MM-DD for day, YYYY-"W"WW for week, YYYY-MM for month.
   */
  private truncExpression(groupBy: GroupBy): string {
    switch (groupBy) {
      case 'week':
        return `TO_CHAR(DATE_TRUNC('week', booking.startTime), 'IYYY-"W"IW')`;
      case 'month':
        return `TO_CHAR(DATE_TRUNC('month', booking.startTime), 'YYYY-MM')`;
      case 'day':
      default:
        return `TO_CHAR(DATE_TRUNC('day', booking.startTime), 'YYYY-MM-DD')`;
    }
  }

  /** Apply startDate / endDate filters to any query builder that has a `booking` alias. */
  private applyDateFilter(qb: any, startDate?: string, endDate?: string): void {
    if (startDate) {
      qb.andWhere('booking.startTime >= :startDate', { startDate: new Date(startDate) });
    }
    if (endDate) {
      // Include the full end day by advancing to the start of the next day
      const end = new Date(endDate);
      end.setDate(end.getDate() + 1);
      qb.andWhere('booking.startTime < :endDate', { endDate: end });
    }
  }

  /** Escape a value for safe CSV inclusion. */
  private csvEscape(value: string | number): string {
    const str = String(value);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }
}
