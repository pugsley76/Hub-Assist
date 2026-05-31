import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ReportsService, RevenueReport } from './reports.service';
import { Booking, BookingStatus } from '../bookings/booking.entity';
import { Workspace, WorkspaceType, WorkspaceAvailability } from '../workspaces/workspace.entity';

// ─── Mock query builder factory ───────────────────────────────────────────────

function makeQb(rawRows: any[] = [], count = 0) {
  const qb: any = {
    innerJoin: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue([]),
    getCount: jest.fn().mockResolvedValue(count),
    getRawMany: jest.fn().mockResolvedValue(rawRows),
  };
  return qb;
}

function makeWorkspace(overrides: Partial<Workspace> = {}): Workspace {
  return {
    id: 'ws-1',
    name: 'Hot Desk A',
    type: WorkspaceType.HOT_DESK,
    capacity: 10,
    pricePerHour: 15,
    availability: WorkspaceAvailability.AVAILABLE,
    description: '',
    amenities: [],
    isActive: true,
    createdAt: new Date('2024-01-01'),
    updatedAt: new Date('2024-01-01'),
    deletedAt: null as any,
    ...overrides,
  } as Workspace;
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('ReportsService', () => {
  let service: ReportsService;
  let mockBookingQb: ReturnType<typeof makeQb>;
  let mockWorkspaceQb: ReturnType<typeof makeQb>;

  const mockBookingRepo = {
    createQueryBuilder: jest.fn(),
  };
  const mockWorkspaceRepo = {
    createQueryBuilder: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportsService,
        { provide: getRepositoryToken(Booking), useValue: mockBookingRepo },
        { provide: getRepositoryToken(Workspace), useValue: mockWorkspaceRepo },
      ],
    }).compile();

    service = module.get<ReportsService>(ReportsService);
  });

  afterEach(() => jest.clearAllMocks());

  // ── getRevenue ──────────────────────────────────────────────────────────────

  describe('getRevenue()', () => {
    it('returns correct totals for a mocked booking dataset', async () => {
      const rawRows = [
        { period: '2024-01-10', totalRevenue: '500.00', bookingCount: '3' },
        { period: '2024-01-15', totalRevenue: '750.50', bookingCount: '5' },
        { period: '2024-01-20', totalRevenue: '250.00', bookingCount: '2' },
      ];
      mockBookingQb = makeQb(rawRows);
      mockBookingRepo.createQueryBuilder.mockReturnValue(mockBookingQb);

      const report = await service.getRevenue({ groupBy: 'day' });

      expect(report.totalRevenue).toBeCloseTo(1500.5, 2);
      expect(report.totalBookings).toBe(10);
      expect(report.periods).toHaveLength(3);
    });

    it('maps period labels correctly', async () => {
      const rawRows = [{ period: '2024-01', totalRevenue: '1000.00', bookingCount: '8' }];
      mockBookingQb = makeQb(rawRows);
      mockBookingRepo.createQueryBuilder.mockReturnValue(mockBookingQb);

      const report = await service.getRevenue({ groupBy: 'month' });

      expect(report.periods[0].period).toBe('2024-01');
      expect(report.groupBy).toBe('month');
    });

    it('returns empty periods array when no bookings match', async () => {
      mockBookingQb = makeQb([]);
      mockBookingRepo.createQueryBuilder.mockReturnValue(mockBookingQb);

      const report = await service.getRevenue({});

      expect(report.periods).toHaveLength(0);
      expect(report.totalRevenue).toBe(0);
      expect(report.totalBookings).toBe(0);
    });

    it('applies startDate filter when provided', async () => {
      mockBookingQb = makeQb([]);
      mockBookingRepo.createQueryBuilder.mockReturnValue(mockBookingQb);

      await service.getRevenue({ startDate: '2024-01-01' });

      expect(mockBookingQb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('startDate'),
        expect.objectContaining({ startDate: new Date('2024-01-01') }),
      );
    });

    it('applies endDate filter when provided', async () => {
      mockBookingQb = makeQb([]);
      mockBookingRepo.createQueryBuilder.mockReturnValue(mockBookingQb);

      await service.getRevenue({ endDate: '2024-01-31' });

      expect(mockBookingQb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('endDate'),
        expect.any(Object),
      );
    });

    it('applies workspaceType filter when provided', async () => {
      mockBookingQb = makeQb([]);
      mockBookingRepo.createQueryBuilder.mockReturnValue(mockBookingQb);

      await service.getRevenue({ workspaceType: WorkspaceType.PRIVATE_OFFICE });

      expect(mockBookingQb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('workspaceType'),
        { workspaceType: WorkspaceType.PRIVATE_OFFICE },
      );
    });

    it('applies status filter when provided', async () => {
      mockBookingQb = makeQb([]);
      mockBookingRepo.createQueryBuilder.mockReturnValue(mockBookingQb);

      await service.getRevenue({ status: BookingStatus.CONFIRMED });

      expect(mockBookingQb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('status'),
        { status: BookingStatus.CONFIRMED },
      );
    });

    it('returns only January bookings when date filter is 2024-01-01 to 2024-01-31', async () => {
      const januaryRows = [
        { period: '2024-01-05', totalRevenue: '200.00', bookingCount: '2' },
        { period: '2024-01-20', totalRevenue: '300.00', bookingCount: '3' },
      ];
      mockBookingQb = makeQb(januaryRows);
      mockBookingRepo.createQueryBuilder.mockReturnValue(mockBookingQb);

      const report = await service.getRevenue({
        startDate: '2024-01-01',
        endDate: '2024-01-31',
      });

      // All returned periods should be within January
      for (const p of report.periods) {
        expect(p.period.startsWith('2024-01')).toBe(true);
      }
      expect(report.startDate).toBe('2024-01-01');
      expect(report.endDate).toBe('2024-01-31');
    });

    it('handles null/undefined revenue values gracefully', async () => {
      const rawRows = [{ period: '2024-01-01', totalRevenue: null, bookingCount: '0' }];
      mockBookingQb = makeQb(rawRows);
      mockBookingRepo.createQueryBuilder.mockReturnValue(mockBookingQb);

      const report = await service.getRevenue({});

      expect(report.periods[0].totalRevenue).toBe(0);
    });

    it('rounds totalRevenue to 2 decimal places', async () => {
      const rawRows = [
        { period: '2024-01-01', totalRevenue: '333.333', bookingCount: '1' },
        { period: '2024-01-02', totalRevenue: '333.333', bookingCount: '1' },
        { period: '2024-01-03', totalRevenue: '333.334', bookingCount: '1' },
      ];
      mockBookingQb = makeQb(rawRows);
      mockBookingRepo.createQueryBuilder.mockReturnValue(mockBookingQb);

      const report = await service.getRevenue({});

      // 333.333 + 333.333 + 333.334 = 1000.000
      expect(report.totalRevenue).toBe(1000);
    });
  });

  // ── buildRevenueCsv ─────────────────────────────────────────────────────────

  describe('buildRevenueCsv()', () => {
    const sampleReport: RevenueReport = {
      startDate: '2024-01-01',
      endDate: '2024-01-31',
      workspaceType: null,
      status: null,
      groupBy: 'day',
      totalRevenue: 1500.5,
      totalBookings: 10,
      periods: [
        { period: '2024-01-10', totalRevenue: 500, bookingCount: 3 },
        { period: '2024-01-15', totalRevenue: 750.5, bookingCount: 5 },
        { period: '2024-01-20', totalRevenue: 250, bookingCount: 2 },
      ],
    };

    it('includes the CSV header row', () => {
      const csv = service.buildRevenueCsv(sampleReport);
      expect(csv).toContain('period,totalRevenue,bookingCount');
    });

    it('includes one data row per period', () => {
      const csv = service.buildRevenueCsv(sampleReport);
      expect(csv).toContain('2024-01-10,500,3');
      expect(csv).toContain('2024-01-15,750.5,5');
      expect(csv).toContain('2024-01-20,250,2');
    });

    it('row count matches the number of periods', () => {
      const csv = service.buildRevenueCsv(sampleReport);
      // Count data rows (lines after the header that don't start with #)
      const dataRows = csv
        .split('\r\n')
        .filter((l) => l && !l.startsWith('#') && l !== 'period,totalRevenue,bookingCount');
      expect(dataRows).toHaveLength(sampleReport.periods.length);
    });

    it('includes metadata comment lines', () => {
      const csv = service.buildRevenueCsv(sampleReport);
      expect(csv).toContain('# Revenue Report');
      expect(csv).toContain('# Start Date: 2024-01-01');
      expect(csv).toContain('# End Date: 2024-01-31');
      expect(csv).toContain('# Total Revenue: 1500.5');
    });

    it('produces empty data section when periods array is empty', () => {
      const emptyReport: RevenueReport = { ...sampleReport, periods: [], totalRevenue: 0, totalBookings: 0 };
      const csv = service.buildRevenueCsv(emptyReport);
      expect(csv).toContain('period,totalRevenue,bookingCount');
      const dataRows = csv
        .split('\r\n')
        .filter((l) => l && !l.startsWith('#') && l !== 'period,totalRevenue,bookingCount');
      expect(dataRows).toHaveLength(0);
    });
  });

  // ── getOccupancy ────────────────────────────────────────────────────────────

  describe('getOccupancy()', () => {
    it('calculates utilisation percentage correctly', async () => {
      const ws = makeWorkspace({ capacity: 10 });
      mockWorkspaceQb = makeQb();
      mockWorkspaceQb.getMany.mockResolvedValue([ws]);
      mockWorkspaceRepo.createQueryBuilder.mockReturnValue(mockWorkspaceQb);

      // 7 confirmed bookings out of capacity 10 → 70%
      mockBookingQb = makeQb([], 7);
      mockBookingRepo.createQueryBuilder.mockReturnValue(mockBookingQb);

      const report = await service.getOccupancy({});

      expect(report.workspaces[0].utilizationPct).toBe(70);
      expect(report.workspaces[0].confirmedBookings).toBe(7);
    });

    it('caps utilisation at 100% when bookings exceed capacity', async () => {
      const ws = makeWorkspace({ capacity: 5 });
      mockWorkspaceQb = makeQb();
      mockWorkspaceQb.getMany.mockResolvedValue([ws]);
      mockWorkspaceRepo.createQueryBuilder.mockReturnValue(mockWorkspaceQb);

      mockBookingQb = makeQb([], 20); // 20 bookings, capacity 5
      mockBookingRepo.createQueryBuilder.mockReturnValue(mockBookingQb);

      const report = await service.getOccupancy({});

      expect(report.workspaces[0].utilizationPct).toBe(100);
    });

    it('returns 0% utilisation for workspace with zero capacity', async () => {
      const ws = makeWorkspace({ capacity: 0 });
      mockWorkspaceQb = makeQb();
      mockWorkspaceQb.getMany.mockResolvedValue([ws]);
      mockWorkspaceRepo.createQueryBuilder.mockReturnValue(mockWorkspaceQb);

      mockBookingQb = makeQb([], 5);
      mockBookingRepo.createQueryBuilder.mockReturnValue(mockBookingQb);

      const report = await service.getOccupancy({});

      expect(report.workspaces[0].utilizationPct).toBe(0);
    });

    it('returns empty workspaces array when none are active', async () => {
      mockWorkspaceQb = makeQb();
      mockWorkspaceQb.getMany.mockResolvedValue([]);
      mockWorkspaceRepo.createQueryBuilder.mockReturnValue(mockWorkspaceQb);

      const report = await service.getOccupancy({});

      expect(report.workspaces).toHaveLength(0);
    });
  });
});
