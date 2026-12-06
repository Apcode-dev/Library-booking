import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import prisma from '../config/prisma';
import {
  autoReconcileExpiredAttendance,
  createIstDateTime,
  getIstDateString,
} from '../utils/attendance.reconcile';

function parseMinutes(hhmm?: string | null): number | null {
  if (!hhmm || !hhmm.includes(':')) return null;
  const [h, m] = hhmm.split(':').map((v) => parseInt(v, 10));
  if (isNaN(h) || isNaN(m)) return null;
  return h * 60 + m;
}

function getCurrentIstMinutes(now: Date = new Date()): number {
  const istTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  const [h, m] = istTime.split(':').map((v) => parseInt(v, 10) || 0);
  return h * 60 + m;
}

/**
 * Determines whether a booking is currently active/reserved for live seat map & occupancy.
 * Handles IST calendar dates & overnight shifts reliably regardless of server UTC timezone.
 */
function evaluateLiveBookingState(
  b: any,
  now: Date,
  todayIstStr: string,
  nowIstMins: number,
  openAttendanceByBookingId: Map<string, any>
): { isReservedNow: boolean; isCheckedInNow: boolean; isOccupyingNow: boolean } {
  const activeStatuses = ['CONFIRMED', 'CHECKED_IN', 'ACTIVE'];
  if (!activeStatuses.includes(b.status)) {
    return { isReservedNow: false, isCheckedInNow: false, isOccupyingNow: false };
  }

  const openAttToday = openAttendanceByBookingId.get(b.id);
  const isPass = b.bookingType === 'MONTHLY' || b.bookingType === 'YEARLY';

  if (isPass) {
    const isNotExpired = !b.validUntil || new Date(b.validUntil) >= now;
    if (!isNotExpired) {
      return { isReservedNow: false, isCheckedInNow: false, isOccupyingNow: false };
    }

    const checkedIn = Boolean(openAttToday && openAttToday.date === todayIstStr) || Boolean(b.isCurrentlyInside);

    // Check if hour-based recurring shift is active right now
    const startMins = parseMinutes(b.startTime);
    const endMins = parseMinutes(b.endTime);
    let inShiftNow = true;
    if (startMins !== null && endMins !== null) {
      if (endMins > startMins) {
        inShiftNow = nowIstMins >= startMins && nowIstMins <= endMins;
      } else {
        // Overnight shift (e.g. 20:00 to 08:00)
        inShiftNow = nowIstMins >= startMins || nowIstMins <= endMins;
      }
    }

    return {
      isReservedNow: true,
      isCheckedInNow: checkedIn,
      isOccupyingNow: checkedIn || inShiftNow,
    };
  }

  // HOURLY or DAILY booking
  const bDate = b.date || getIstDateString(new Date(b.createdAt));
  if (bDate > todayIstStr) {
    // Future date booking (upcoming tomorrow+)
    return { isReservedNow: false, isCheckedInNow: false, isOccupyingNow: false };
  }

  const startMins = parseMinutes(b.startTime);
  const endMins = parseMinutes(b.endTime);
  const isOvernight = startMins !== null && endMins !== null && endMins <= startMins;

  if (bDate < todayIstStr) {
    // Past date: only valid if it was yesterday's overnight slot ending this morning
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const yesterdayStr = getIstDateString(yesterday);
    if (bDate === yesterdayStr && isOvernight && endMins !== null && nowIstMins <= endMins) {
      const checkedIn = Boolean(openAttToday) || b.status === 'CHECKED_IN' || Boolean(b.isCurrentlyInside);
      return { isReservedNow: true, isCheckedInNow: checkedIn, isOccupyingNow: true };
    }
    return { isReservedNow: false, isCheckedInNow: false, isOccupyingNow: false };
  }

  // bDate === todayIstStr
  if (startMins !== null && endMins !== null) {
    const slotEndPassed = !isOvernight && nowIstMins > endMins;
    if (slotEndPassed) {
      return { isReservedNow: false, isCheckedInNow: false, isOccupyingNow: false };
    }
    const checkedIn = Boolean(openAttToday) || b.status === 'CHECKED_IN' || Boolean(b.isCurrentlyInside);
    const inWindow = isOvernight
      ? nowIstMins >= startMins
      : nowIstMins >= startMins && nowIstMins <= endMins;
    return {
      isReservedNow: true,
      isCheckedInNow: checkedIn,
      isOccupyingNow: checkedIn || inWindow,
    };
  }

  // Fallback if times weren't specified on today's booking
  const checkedIn = Boolean(openAttToday) || b.status === 'CHECKED_IN' || Boolean(b.isCurrentlyInside);
  return { isReservedNow: true, isCheckedInNow: checkedIn, isOccupyingNow: true };
}

export class ManagerController {
  /**
   * Get Manager Assigned Library Dashboard (Fast unified live data)
   */
  static async getDashboard(req: Request, res: Response): Promise<void> {
    try {
      const managerId = req.user!.id;
      const manager = await prisma.user.findUnique({
        where: { id: managerId },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          avatar: true,
          role: true,
          securityPin: true,
          assignedLibraryId: true,
        },
      });

      if (!manager || !manager.assignedLibraryId) {
        res.status(403).json({
          success: false,
          message: 'Access Denied: No library has been assigned to this manager account.',
        });
        return;
      }

      const libraryId = manager.assignedLibraryId;
      const now = new Date();
      const todayDateStr = getIstDateString(now);
      const nowIstMins = getCurrentIstMinutes(now);
      const [currentYearStr, currentMonthStr] = todayDateStr.split('-');
      const currentYear = parseInt(currentYearStr, 10);
      const currentMonth = parseInt(currentMonthStr, 10) - 1;
      const currentMonthKey = `${currentYearStr}-${currentMonthStr}`;

      // Run auto-reconciliation first so attendance & check-out status is fresh
      await autoReconcileExpiredAttendance(libraryId);

      // Fetch library structure + bookings + active locks + attendances in parallel (4 fast queries instead of 15+ nested joins)
      const [library, rawBookings, activeLocks, recentAttendanceLogs, todayCheckIns] = await Promise.all([
        prisma.library.findUnique({
          where: { id: libraryId },
          include: {
            seatZones: {
              include: {
                seats: {
                  orderBy: { seatNumber: 'asc' },
                },
              },
            },
            seats: {
              orderBy: { seatNumber: 'asc' },
            },
          },
        }),
        prisma.booking.findMany({
          where: { libraryId },
          include: {
            payment: true,
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
                avatar: true,
                studentId: true,
              },
            },
            seat: { select: { id: true, seatNumber: true, seatType: true, category: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.seatLock.findMany({
          where: {
            seat: { libraryId },
            status: 'ACTIVE',
            expiresAt: { gt: now },
          },
        }),
        prisma.attendance.findMany({
          where: { libraryId },
          include: {
            user: { select: { id: true, name: true, phone: true, email: true, avatar: true } },
            booking: {
              select: {
                id: true,
                bookingCode: true,
                bookingType: true,
                startTime: true,
                endTime: true,
                validUntil: true,
                seat: { select: { seatNumber: true } },
              },
            },
          },
          orderBy: { checkInTime: 'desc' },
          take: 150,
        }),
        prisma.attendance.count({
          where: {
            libraryId,
            date: todayDateStr,
          },
        }),
      ]);

      if (!library) {
        res.status(404).json({
          success: false,
          message: 'Assigned library not found or has been removed.',
        });
        return;
      }

      // Sync totalSeats column if actual created seats count differs
      const actualSeatCount = library.seats?.length || 0;
      const effectiveTotalSeats = actualSeatCount > 0 ? actualSeatCount : library.totalSeats || 0;
      if (actualSeatCount > 0 && library.totalSeats !== actualSeatCount) {
        prisma.library
          .update({ where: { id: libraryId }, data: { totalSeats: actualSeatCount } })
          .catch(() => {});
      }

      // Build open attendance lookup (unclosed punches)
      const openAttendanceByBookingId = new Map<string, any>();
      for (const att of recentAttendanceLogs) {
        if (!att.checkOutTime && att.bookingId && !openAttendanceByBookingId.has(att.bookingId)) {
          openAttendanceByBookingId.set(att.bookingId, att);
        }
      }

      // Filter revenue-bearing bookings (matching Owner payout rules)
      const paidStatuses = ['CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'ACTIVE'];
      const revenueBookings = rawBookings.filter((b) => paidStatuses.includes(b.status));

      let todayNetEarnings = 0;
      let todayGrossRevenue = 0;
      let currentMonthNetEarnings = 0;
      let currentMonthGrossRevenue = 0;
      let totalBranchNetEarnings = 0;
      let totalBranchGrossRevenue = 0;

      const oldRecordsMap = new Map<string, { totalRevenue: number; netEarnings: number; bookingsCount: number }>();
      const monthNames = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December',
      ];

      for (const b of revenueBookings) {
        const gross = b.payment?.amount ?? b.totalAmount ?? 0;
        const net = b.payment?.ownerEarnings ?? Math.round(gross * 0.9 * 100) / 100;
        const bDateStr =
          b.date ||
          (b.createdAt ? getIstDateString(new Date(b.createdAt)) : '');
        const bMonthKey = bDateStr ? bDateStr.slice(0, 7) : currentMonthKey;

        totalBranchGrossRevenue += gross;
        totalBranchNetEarnings += net;

        if (bDateStr === todayDateStr) {
          todayGrossRevenue += gross;
          todayNetEarnings += net;
        }

        if (bMonthKey === currentMonthKey) {
          currentMonthGrossRevenue += gross;
          currentMonthNetEarnings += net;
        } else if (bMonthKey < currentMonthKey) {
          const current = oldRecordsMap.get(bMonthKey) || {
            totalRevenue: 0,
            netEarnings: 0,
            bookingsCount: 0,
          };
          current.totalRevenue += gross;
          current.netEarnings += net;
          current.bookingsCount += 1;
          oldRecordsMap.set(bMonthKey, current);
        }
      }

      const oldRecords = Array.from(oldRecordsMap.entries())
        .map(([mKey, data]) => {
          const [y, m] = mKey.split('-');
          const monthIndex = parseInt(m, 10) - 1;
          const label = `${monthNames[monthIndex] || mKey} ${y}`;
          return {
            monthKey: mKey,
            label,
            totalRevenue: Math.round(data.netEarnings * 100) / 100,
            grossRevenue: Math.round(data.totalRevenue * 100) / 100,
            bookingsCount: data.bookingsCount,
          };
        })
        .sort((a, b) => b.monthKey.localeCompare(a.monthKey));

      // Map active/live bookings & locks by seatId for instant O(1) lookup
      const seatLiveBookingMap = new Map<string, { booking: any; isCheckedInNow: boolean; isOccupyingNow: boolean }>();
      let liveReservedCount = 0;
      let liveOccupiedCount = 0;

      for (const b of rawBookings) {
        const evalState = evaluateLiveBookingState(b, now, todayDateStr, nowIstMins, openAttendanceByBookingId);
        if (!evalState.isReservedNow) continue;

        liveReservedCount += 1;
        if (evalState.isOccupyingNow) {
          liveOccupiedCount += 1;
        }

        const existing = seatLiveBookingMap.get(b.seatId);
        // Prefer CHECKED_IN or currently occupying booking over merely reserved
        if (!existing || (evalState.isCheckedInNow && !existing.isCheckedInNow) || (evalState.isOccupyingNow && !existing.isOccupyingNow)) {
          seatLiveBookingMap.set(b.seatId, {
            booking: b,
            isCheckedInNow: evalState.isCheckedInNow,
            isOccupyingNow: evalState.isOccupyingNow,
          });
        }
      }

      const lockBySeatId = new Map<string, any>();
      for (const lock of activeLocks) {
        if (!lockBySeatId.has(lock.seatId)) {
          lockBySeatId.set(lock.seatId, lock);
        }
      }

      const occupiedSeatCount = seatLiveBookingMap.size;
      const occupancySeatsCount = Math.max(liveOccupiedCount, occupiedSeatCount);
      const occupancyRate =
        effectiveTotalSeats > 0
          ? Math.min(100, Math.round((occupancySeatsCount / effectiveTotalSeats) * 100))
          : 0;

      const formatSeat = (seat: any) => {
        const liveEntry = seatLiveBookingMap.get(seat.id);
        const activeBooking = liveEntry?.booking || null;
        const activeLock = lockBySeatId.get(seat.id) || null;
        const openAtt = activeBooking ? openAttendanceByBookingId.get(activeBooking.id) : null;

        let computedStatus = 'AVAILABLE';
        if (!seat.isAvailable) {
          computedStatus = 'MAINTENANCE';
        } else if (liveEntry?.isCheckedInNow) {
          computedStatus = 'CHECKED_IN';
        } else if (activeBooking) {
          computedStatus = 'BOOKED';
        } else if (activeLock) {
          computedStatus = 'LOCKED';
        }

        return {
          id: seat.id,
          seatNumber: seat.seatNumber,
          seatType: seat.seatType,
          category: seat.category || 'HOURLY',
          hourlyPrice: seat.hourlyPrice,
          hasPowerSocket: seat.hasPowerSocket,
          hasLamp: seat.hasLamp,
          isAvailable: seat.isAvailable,
          libraryId: seat.libraryId,
          seatZoneId: seat.seatZoneId,
          status: computedStatus,
          activeBookingId: activeBooking?.id || null,
          activeStudentName: activeBooking?.user?.name || null,
          activeStudentPhone: activeBooking?.user?.phone || null,
          activeStudentAvatar: activeBooking?.user?.avatar || null,
          activeBookingCode: activeBooking?.bookingCode || null,
          activeBookingType: activeBooking?.bookingType || null,
          activeSlotTime:
            activeBooking?.startTime && activeBooking?.endTime
              ? `${activeBooking.startTime} - ${activeBooking.endTime}`
              : null,
          activeValidUntil: activeBooking?.validUntil || null,
          activeAttendanceId: openAtt?.id || null,
        };
      };

      const formattedSeatZones = (library.seatZones || []).map((zone) => ({
        ...zone,
        seats: (zone.seats || []).map(formatSeat),
      }));

      const formattedDirectSeats = (library.seats || []).map(formatSeat);

      res.json({
        success: true,
        manager: {
          id: manager.id,
          name: manager.name,
          email: manager.email,
          phone: manager.phone,
          avatar: manager.avatar,
          hasPin: Boolean(manager.securityPin),
        },
        library: {
          ...library,
          totalSeats: effectiveTotalSeats,
          photos: JSON.parse(library.photos || '[]'),
          facilities: JSON.parse(library.facilities || '[]'),
          seatZones: formattedSeatZones,
          seats: formattedDirectSeats,
        },
        todayCheckIns,
        recentAttendance: recentAttendanceLogs,
        activeBookings: liveReservedCount,
        allBookings: rawBookings,
        metrics: {
          todayRevenue: Math.round(todayNetEarnings * 100) / 100,
          todayGrossRevenue: Math.round(todayGrossRevenue * 100) / 100,
          currentMonthRevenue: Math.round(currentMonthNetEarnings * 100) / 100,
          currentMonthGrossRevenue: Math.round(currentMonthGrossRevenue * 100) / 100,
          totalBranchNetEarnings: Math.round(totalBranchNetEarnings * 100) / 100,
          totalBranchGrossRevenue: Math.round(totalBranchGrossRevenue * 100) / 100,
          currentMonthName: `${monthNames[currentMonth]} ${currentYear}`,
          totalSeats: effectiveTotalSeats,
          onlineSeats: formattedDirectSeats.filter((s) => s.isAvailable !== false).length,
          occupiedSeats: occupancySeatsCount,
          occupancyRate,
          oldRecords,
          lastUpdatedAt: now.toISOString(),
        },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to fetch manager dashboard', error: error.message });
    }
  }

  /**
   * Verify Manager's Security PIN to Unlock Branch Card
   */
  static async verifyPin(req: Request, res: Response): Promise<void> {
    try {
      const managerId = req.user!.id;
      const { pin } = req.body;

      if (!pin) {
        res.status(400).json({ success: false, message: 'Security PIN is required.' });
        return;
      }

      const manager = await prisma.user.findUnique({
        where: { id: managerId },
        select: { securityPin: true },
      });

      if (!manager || !manager.securityPin) {
        res.status(400).json({
          success: false,
          message: 'Security PIN has not been configured for your account. Please ask the library owner.',
        });
        return;
      }

      const isMatch = await bcrypt.compare(pin.toString().trim(), manager.securityPin);
      if (!isMatch) {
        res.status(401).json({ success: false, message: 'Incorrect 6-digit Security PIN.' });
        return;
      }

      res.json({ success: true, message: 'Branch card unlocked successfully!' });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to verify PIN', error: error.message });
    }
  }

  /**
   * Get Bookings strictly for the Manager's Assigned Library
   * scope: 'daily' (today's bookings + valid monthly/yearly passes) | 'all' | 'passes'
   */
  static async getBookings(req: Request, res: Response): Promise<void> {
    try {
      const manager = await prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { assignedLibraryId: true },
      });

      if (!manager || !manager.assignedLibraryId) {
        res.status(403).json({ success: false, message: 'No assigned library found.' });
        return;
      }

      const scope = (req.query.scope as string) || 'all';
      const now = new Date();
      const todayDateStr = getIstDateString(now);
      const startOfDayIst = new Date(`${todayDateStr}T00:00:00+05:30`);

      const whereClause: any = { libraryId: manager.assignedLibraryId };
      if (scope === 'daily') {
        whereClause.OR = [
          { date: todayDateStr },
          { createdAt: { gte: startOfDayIst } },
          {
            AND: [
              { bookingType: { in: ['MONTHLY', 'YEARLY'] } },
              { status: { in: ['CONFIRMED', 'CHECKED_IN', 'ACTIVE'] } },
              { OR: [{ validUntil: null }, { validUntil: { gte: now } }] },
            ],
          },
          { status: 'CHECKED_IN', isCurrentlyInside: true },
        ];
      } else if (scope === 'passes') {
        whereClause.bookingType = { in: ['MONTHLY', 'YEARLY'] };
      }

      const bookings = await prisma.booking.findMany({
        where: whereClause,
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              avatar: true,
              studentId: true,
            },
          },
          seat: { select: { id: true, seatNumber: true, seatType: true } },
          payment: true,
        },
        orderBy: { createdAt: 'desc' },
      });

      res.json({ success: true, todayDate: todayDateStr, count: bookings.length, bookings });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to fetch bookings', error: error.message });
    }
  }

  /**
   * Get Daily Bookings specifically (includes active passes valid today)
   */
  static async getDailyBookings(req: Request, res: Response): Promise<void> {
    req.query.scope = 'daily';
    return ManagerController.getBookings(req, res);
  }

  /**
   * Dedicated Attendance Register endpoint for Manager's Assigned Library
   */
  static async getAttendance(req: Request, res: Response): Promise<void> {
    try {
      const manager = await prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { assignedLibraryId: true },
      });

      if (!manager || !manager.assignedLibraryId) {
        res.status(403).json({ success: false, message: 'No assigned library found.' });
        return;
      }

      const libraryId = manager.assignedLibraryId;
      await autoReconcileExpiredAttendance(libraryId);

      const todayDateStr = getIstDateString();
      const [attendanceLogs, todayCheckIns] = await Promise.all([
        prisma.attendance.findMany({
          where: { libraryId },
          include: {
            user: { select: { id: true, name: true, phone: true, email: true, avatar: true } },
            booking: {
              select: {
                id: true,
                bookingCode: true,
                bookingType: true,
                startTime: true,
                endTime: true,
                validUntil: true,
                seat: { select: { seatNumber: true } },
              },
            },
          },
          orderBy: { checkInTime: 'desc' },
          take: 200,
        }),
        prisma.attendance.count({
          where: { libraryId, date: todayDateStr },
        }),
      ]);

      res.json({
        success: true,
        todayDate: todayDateStr,
        todayCheckIns,
        attendanceLogs,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to fetch attendance logs', error: error.message });
    }
  }

  /**
   * Manager Check-Out / Force Exit a student still inside
   */
  static async checkOutAttendance(req: Request, res: Response): Promise<void> {
    try {
      const manager = await prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { assignedLibraryId: true },
      });

      if (!manager || !manager.assignedLibraryId) {
        res.status(403).json({ success: false, message: 'No assigned library found.' });
        return;
      }

      const { id } = req.params;
      const now = new Date();

      // Match either by attendance.id or bookingId (for open attendance)
      let attendance = await prisma.attendance.findFirst({
        where: {
          libraryId: manager.assignedLibraryId,
          OR: [{ id }, { bookingId: id, checkOutTime: null }],
        },
        include: {
          booking: { select: { id: true, bookingType: true } },
          user: { select: { name: true } },
        },
        orderBy: { checkInTime: 'desc' },
      });

      if (!attendance) {
        // Fallback: check if booking exists in manager's library without attendance row
        const booking = await prisma.booking.findFirst({
          where: { id, libraryId: manager.assignedLibraryId },
        });
        if (!booking) {
          res.status(404).json({ success: false, message: 'Attendance or booking record not found.' });
          return;
        }
        await prisma.booking.update({
          where: { id: booking.id },
          data: {
            checkOutTime: now,
            checkOutType: 'MANAGER_MANUAL',
            isCurrentlyInside: false,
            ...(booking.bookingType === 'HOURLY' ? { status: 'COMPLETED' } : {}),
          },
        });
        res.json({ success: true, message: 'Student checked out successfully!' });
        return;
      }

      const diffMs = now.getTime() - new Date(attendance.checkInTime).getTime();
      const durationMinutes = Math.max(1, Math.round(diffMs / (1000 * 60)));

      await prisma.attendance.update({
        where: { id: attendance.id },
        data: {
          checkOutTime: now,
          checkOutType: 'MANAGER_MANUAL',
          durationMinutes,
          manualExitNotes: 'Checked out by Branch Manager',
        },
      });

      if (attendance.bookingId) {
        await prisma.booking.update({
          where: { id: attendance.bookingId },
          data: {
            checkOutTime: now,
            checkOutType: 'MANAGER_MANUAL',
            isCurrentlyInside: false,
            ...(attendance.booking?.bookingType === 'HOURLY' ? { status: 'COMPLETED' } : {}),
          },
        });
      }

      res.json({
        success: true,
        message: `${attendance.user?.name || 'Student'} checked out cleanly!`,
        checkOutTime: now,
        durationMinutes,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to check out student', error: error.message });
    }
  }

  /**
   * Get Old Bookings (Day-by-Day Historical Archive with auto-archival into database)
   */
  static async getOldBookings(req: Request, res: Response): Promise<void> {
    try {
      const manager = await prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { assignedLibraryId: true },
      });

      if (!manager || !manager.assignedLibraryId) {
        res.status(403).json({ success: false, message: 'No assigned library found.' });
        return;
      }

      const libraryId = manager.assignedLibraryId;
      const todayDateStr = getIstDateString();

      // 1. Fetch past bookings prior to today for this library
      const pastBookings = await prisma.booking.findMany({
        where: {
          libraryId,
          date: { lt: todayDateStr },
        },
        include: {
          user: { select: { id: true, name: true, email: true, phone: true, studentId: true } },
          seat: { select: { id: true, seatNumber: true, seatType: true } },
          payment: true,
        },
        orderBy: { date: 'desc' },
      });

      const dateMap = new Map<string, typeof pastBookings>();
      for (const b of pastBookings) {
        const bDate = b.date || (b.createdAt ? getIstDateString(new Date(b.createdAt)) : '');
        if (!bDate || bDate >= todayDateStr) continue;
        if (!dateMap.has(bDate)) {
          dateMap.set(bDate, []);
        }
        dateMap.get(bDate)!.push(b);
      }

      // 2. Auto-archive: Upsert each past day into ArchivedDailyBooking table safely
      try {
        for (const [dateStr, dayBookings] of dateMap.entries()) {
          const dayRevenue = dayBookings.reduce(
            (sum, b) => sum + (b.payment?.amount || b.totalAmount || 0),
            0
          );

          const safeBookings = dayBookings.map((b) => ({
            id: b.id,
            bookingCode: b.bookingCode,
            date: b.date,
            startTime: b.startTime,
            endTime: b.endTime,
            bookingType: b.bookingType,
            status: b.status,
            totalAmount: b.totalAmount || b.payment?.amount || 0,
            user: { name: b.user?.name || 'Student', phone: b.user?.phone || '' },
            seat: { seatNumber: b.seat?.seatNumber || 'Desk' },
          }));

          await prisma.archivedDailyBooking.upsert({
            where: {
              libraryId_date: {
                libraryId,
                date: dateStr,
              },
            },
            update: {
              totalBookings: dayBookings.length,
              totalRevenue: dayRevenue,
              bookingsData: JSON.stringify(safeBookings),
            },
            create: {
              libraryId,
              date: dateStr,
              totalBookings: dayBookings.length,
              totalRevenue: dayRevenue,
              bookingsData: JSON.stringify(safeBookings),
            },
          });
        }
      } catch (upsertErr) {
        console.warn('Auto-archival upsert warning:', upsertErr);
      }

      const archivedRecords = await prisma.archivedDailyBooking.findMany({
        where: { libraryId },
        orderBy: { date: 'desc' },
      });

      let days: any[] = [];
      if (archivedRecords.length > 0) {
        days = archivedRecords.map((rec) => {
          let bookings: any[] = [];
          try {
            bookings = JSON.parse(rec.bookingsData);
          } catch (_) {}

          const parsedDate = new Date(rec.date);
          const formattedDate = !isNaN(parsedDate.getTime())
            ? parsedDate.toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })
            : rec.date;

          return {
            id: rec.id,
            date: rec.date,
            formattedDate,
            totalBookings: rec.totalBookings,
            totalRevenue: rec.totalRevenue,
            bookings,
          };
        });
      } else {
        days = Array.from(dateMap.entries())
          .map(([dateStr, dayBookings]) => {
            const dayRevenue = dayBookings.reduce(
              (sum, b) => sum + (b.payment?.amount || b.totalAmount || 0),
              0
            );
            const parsedDate = new Date(dateStr);
            const formattedDate = !isNaN(parsedDate.getTime())
              ? parsedDate.toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })
              : dateStr;

            return {
              id: `arch-${dateStr}`,
              date: dateStr,
              formattedDate,
              totalBookings: dayBookings.length,
              totalRevenue: dayRevenue,
              bookings: dayBookings,
            };
          })
          .sort((a, b) => b.date.localeCompare(a.date));
      }

      res.json({
        success: true,
        daysCount: days.length,
        days,
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: 'Failed to fetch old bookings archive',
        error: error.message,
      });
    }
  }

  /**
   * Verify QR Code Pass strictly for Manager's Assigned Library
   */
  static async verifyQrCode(req: Request, res: Response): Promise<void> {
    try {
      const manager = await prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { assignedLibraryId: true },
      });

      if (!manager || !manager.assignedLibraryId) {
        res.status(403).json({ success: false, message: 'No assigned library found.' });
        return;
      }

      const { bookingCode } = req.body;
      if (!bookingCode) {
        res.status(400).json({ success: false, message: 'Booking code or QR payload is required.' });
        return;
      }

      let cleanCode = bookingCode.trim();
      try {
        const parsed = JSON.parse(cleanCode);
        if (parsed.code) cleanCode = parsed.code.trim();
        else if (parsed.bookingCode) cleanCode = parsed.bookingCode.trim();
        else if (parsed.id) cleanCode = parsed.id.trim();
      } catch (_) {}

      const booking = await prisma.booking.findFirst({
        where: {
          OR: [{ bookingCode: cleanCode }, { id: cleanCode }],
        },
        include: {
          user: { select: { id: true, name: true, email: true, phone: true, avatar: true, studentId: true } },
          library: { select: { id: true, name: true, city: true } },
          seat: { select: { id: true, seatNumber: true, seatType: true } },
          payment: true,
        },
      });

      if (!booking) {
        res.status(404).json({
          success: false,
          message: 'Invalid QR Pass: No matching booking record found.',
        });
        return;
      }

      if (booking.libraryId !== manager.assignedLibraryId) {
        res.status(403).json({
          success: false,
          message: `Pass Not Valid: This booking pass is registered for "${booking.library.name}", not your branch!`,
        });
        return;
      }

      const now = new Date();
      const isExpired = booking.validUntil ? now > new Date(booking.validUntil) : false;

      // Check today's IST attendance for this pass
      const todayDateStr = getIstDateString(now);
      const todayAttendance = await prisma.attendance.findUnique({
        where: {
          bookingId_date: {
            bookingId: booking.id,
            date: todayDateStr,
          },
        },
      });

      const totalAttendances = await prisma.attendance.count({
        where: { bookingId: booking.id },
      });

      res.json({
        success: true,
        valid: !isExpired,
        isExpired,
        alreadyMarkedToday: !!todayAttendance,
        todayAttendance,
        totalAttendances,
        booking: {
          id: booking.id,
          bookingCode: booking.bookingCode,
          bookingType: booking.bookingType || 'HOURLY',
          validUntil: booking.validUntil,
          date: booking.date,
          startTime: booking.startTime,
          endTime: booking.endTime,
          totalAmount: booking.totalAmount,
          status: booking.status,
          student: booking.user,
          libraryName: booking.library.name,
          seatNumber: booking.seat?.seatNumber,
          paymentStatus: booking.payment?.paymentStatus || 'PAID',
        },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'QR verification failed', error: error.message });
    }
  }

  /**
   * Check in / Punch Attendance strictly for Manager's Assigned Library (IST safe)
   */
  static async checkInBooking(req: Request, res: Response): Promise<void> {
    try {
      const manager = await prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { assignedLibraryId: true },
      });

      if (!manager || !manager.assignedLibraryId) {
        res.status(403).json({ success: false, message: 'No assigned library found.' });
        return;
      }

      const { bookingId, bookingCode } = req.body;
      let codeOrId = (bookingCode || bookingId || '').trim();
      try {
        const parsed = JSON.parse(codeOrId);
        if (parsed.code) codeOrId = parsed.code.trim();
        else if (parsed.bookingCode) codeOrId = parsed.bookingCode.trim();
        else if (parsed.id) codeOrId = parsed.id.trim();
      } catch (_) {}

      const booking = await prisma.booking.findFirst({
        where: {
          OR: [{ bookingCode: codeOrId }, { id: codeOrId }],
        },
        include: { user: true, seat: true, library: true },
      });

      if (!booking) {
        res.status(404).json({ success: false, message: 'Booking not found.' });
        return;
      }

      if (booking.libraryId !== manager.assignedLibraryId) {
        res.status(403).json({
          success: false,
          message: 'Access Denied: You cannot check in students for other libraries.',
        });
        return;
      }

      const now = new Date();
      const todayDateStr = getIstDateString(now);

      const existingAttendance = await prisma.attendance.findUnique({
        where: {
          bookingId_date: {
            bookingId: booking.id,
            date: todayDateStr,
          },
        },
      });

      if (existingAttendance) {
        res.json({
          success: true,
          alreadyMarked: true,
          message: `Attendance already recorded for today at ${new Date(existingAttendance.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}!`,
          attendance: existingAttendance,
        });
        return;
      }

      const attendance = await prisma.attendance.create({
        data: {
          userId: booking.userId,
          bookingId: booking.id,
          libraryId: booking.libraryId,
          date: todayDateStr,
          checkInTime: now,
          passType: booking.bookingType || 'HOURLY',
          seatNumber: booking.seat?.seatNumber || null,
        },
      });

      await prisma.booking.update({
        where: { id: booking.id },
        data: { checkInTime: now, status: 'CHECKED_IN', isCurrentlyInside: true },
      });

      res.json({
        success: true,
        message: `Attendance marked successfully for ${booking.user.name} at Desk ${booking.seat?.seatNumber || 'N/A'}!`,
        attendance,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Check-in failed', error: error.message });
    }
  }

  /**
   * Get All Students who have booked this Assigned Library
   */
  static async getUsers(req: Request, res: Response): Promise<void> {
    try {
      const manager = await prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { assignedLibraryId: true },
      });

      if (!manager || !manager.assignedLibraryId) {
        res.status(403).json({ success: false, message: 'No assigned library found.' });
        return;
      }

      const bookings = await prisma.booking.findMany({
        where: { libraryId: manager.assignedLibraryId },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              studentId: true,
              avatar: true,
              city: true,
              state: true,
            },
          },
          seat: { select: { seatNumber: true } },
        },
        orderBy: { createdAt: 'desc' },
      });

      const studentMap = new Map<string, any>();
      for (const b of bookings) {
        if (!b.user) continue;
        if (!studentMap.has(b.user.id)) {
          studentMap.set(b.user.id, {
            ...b.user,
            totalBookings: 0,
            lastVisit: b.createdAt,
            lastSeatNumber: b.seat?.seatNumber || 'N/A',
            bookingStatus: b.status,
          });
        }
        const studentRecord = studentMap.get(b.user.id);
        studentRecord.totalBookings += 1;
      }

      const students = Array.from(studentMap.values());
      res.json({ success: true, students });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to fetch users', error: error.message });
    }
  }

  /**
   * Toggle Desk status in Manager's Assigned Library
   */
  static async toggleSeat(req: Request, res: Response): Promise<void> {
    try {
      const manager = await prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { assignedLibraryId: true },
      });

      if (!manager || !manager.assignedLibraryId) {
        res.status(403).json({ success: false, message: 'No assigned library found.' });
        return;
      }

      const { seatId } = req.params;
      const seat = await prisma.seat.findFirst({
        where: { id: seatId, libraryId: manager.assignedLibraryId },
      });

      if (!seat) {
        res.status(404).json({ success: false, message: 'Seat not found in your assigned library.' });
        return;
      }

      const updated = await prisma.seat.update({
        where: { id: seatId },
        data: { isAvailable: !seat.isAvailable },
      });

      res.json({
        success: true,
        message: `Desk ${updated.seatNumber} is now ${updated.isAvailable ? 'AVAILABLE' : 'UNDER MAINTENANCE'}!`,
        seat: updated,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to toggle seat', error: error.message });
    }
  }
}
