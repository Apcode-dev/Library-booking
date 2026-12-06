import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import prisma from '../config/prisma';
import { EmailService } from '../services/email.service';
import { autoReconcileExpiredAttendance, getIstDateString } from '../utils/attendance.reconcile';

async function resolveActorScope(req: Request): Promise<{
  ownerId: string;
  assignedLibraryId: string | null;
  isManager: boolean;
}> {
  if (req.user?.role === 'MANAGER') {
    const mgr = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        assignedLibraryId: true,
        assignedLibrary: { select: { ownerId: true } },
      },
    });
    if (!mgr?.assignedLibraryId || !mgr.assignedLibrary?.ownerId) {
      throw new Error('NO_ASSIGNED_LIBRARY');
    }
    return {
      ownerId: mgr.assignedLibrary.ownerId,
      assignedLibraryId: mgr.assignedLibraryId,
      isManager: true,
    };
  }
  return {
    ownerId: req.user!.id,
    assignedLibraryId: null,
    isManager: false,
  };
}

export class OwnerController {
  /**
   * Submit new library for Admin approval (Max 5 libraries per Master Account)
   */
  static async createLibrary(req: Request, res: Response): Promise<void> {
    try {
      const ownerId = req.user!.id;

      // STRICT LIMIT: Max 5 libraries per Owner Master Account
      const existingCount = await prisma.library.count({ where: { ownerId } });
      if (existingCount >= 5) {
        res.status(400).json({
          success: false,
          message: 'Maximum limit reached: You can list a maximum of 5 libraries under your Master Account.',
        });
        return;
      }

      // Generate sequential LID (e.g. LID-102)
      const allCount = await prisma.library.count();
      const generatedLid = `LID-${100 + allCount + 1}`;

      const {
        name,
        tagline,
        description,
        address,
        city,
        district,
        state,
        pincode,
        latitude,
        longitude,
        photos,
        bannerImage,
        interiorImage,
        amenitiesImage,
        facilities,
        hourlyRate,
        dailyRate,
        openingTime,
        closingTime,
        totalSeats,
        enableMembership,
        enableMonthly,
        monthlyRate,
        monthlyDetails,
        enableYearly,
        yearlyRate,
        yearlyDetails,
        taxPercent,
        serviceFee,
        extraChargesDesc,
        hourlySeats,
        monthlySeats,
        yearlySeats,
      } = req.body;

      if (!name || !address || !city || !hourlyRate) {
        res.status(400).json({
          success: false,
          message: 'Name, address, city, and hourlyRate are required.',
        });
        return;
      }

      const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`;

      // Calculate category seat counts
      const isMembershipEnabled = enableMembership !== false;
      const isMonthlyEnabled = isMembershipEnabled && enableMonthly !== false;
      const isYearlyEnabled = isMembershipEnabled && enableYearly !== false;

      const hSeats = Math.max(1, Number(hourlySeats) || (totalSeats ? Math.round(Number(totalSeats) * 0.6) : 10));
      const mSeats = isMonthlyEnabled ? Math.max(0, Number(monthlySeats) || (totalSeats ? Math.round(Number(totalSeats) * 0.25) : 5)) : 0;
      const ySeats = isYearlyEnabled ? Math.max(0, Number(yearlySeats) || (totalSeats ? Math.round(Number(totalSeats) * 0.15) : 5)) : 0;
      const calculatedTotalSeats = hSeats + mSeats + ySeats;

      const library = await prisma.library.create({
        data: {
          lid: generatedLid,
          name,
          slug,
          tagline: tagline || '',
          description: description || 'Quiet, focus-friendly study library.',
          address,
          city,
          district: district || '',
          state: state || 'Delhi',
          pincode: pincode || '110001',
          latitude: Number(latitude) || 28.6139,
          longitude: Number(longitude) || 77.209,
          bannerImage: bannerImage || (Array.isArray(photos) && photos[0]) || 'https://images.unsplash.com/photo-1521587760476-6c12a4b040da?w=1000&auto=format&fit=crop&q=80',
          interiorImage: interiorImage || (Array.isArray(photos) && photos[1]) || 'https://images.unsplash.com/photo-1497633762265-9d179a990aa6?w=1000&auto=format&fit=crop&q=80',
          amenitiesImage: amenitiesImage || (Array.isArray(photos) && photos[2]) || 'https://images.unsplash.com/photo-1517842645767-c639042777db?w=1000&auto=format&fit=crop&q=80',
          photos: JSON.stringify([
            bannerImage || (Array.isArray(photos) && photos[0]) || 'https://images.unsplash.com/photo-1521587760476-6c12a4b040da?w=1000&auto=format&fit=crop&q=80',
            interiorImage || (Array.isArray(photos) && photos[1]) || 'https://images.unsplash.com/photo-1497633762265-9d179a990aa6?w=1000&auto=format&fit=crop&q=80',
            amenitiesImage || (Array.isArray(photos) && photos[2]) || 'https://images.unsplash.com/photo-1517842645767-c639042777db?w=1000&auto=format&fit=crop&q=80',
          ]),
          facilities: JSON.stringify(
            Array.isArray(facilities) && facilities.length > 0
              ? facilities
              : ['Air Conditioned', 'High-speed WiFi', 'Power Sockets', 'Silent Study Zone']
          ),
          hourlyRate: Number(hourlyRate),
          dailyRate: dailyRate ? Number(dailyRate) : Number(hourlyRate) * 8,
          monthlyRate: isMonthlyEnabled && monthlyRate ? Number(monthlyRate) : null,
          yearlyRate: isYearlyEnabled && yearlyRate ? Number(yearlyRate) : null,
          enableMembership: isMembershipEnabled,
          enableMonthly: isMonthlyEnabled,
          monthlyDetails: monthlyDetails || '30 Days Unlimited Study, Dedicated Desk, High-Speed WiFi & Locker Access',
          enableYearly: isYearlyEnabled,
          yearlyDetails: yearlyDetails || '365 Days VIP Access, Fixed Reserved Seat, Free Tea/Coffee & Meeting Room Access',
          taxPercent: taxPercent !== undefined ? Number(taxPercent) : 0,
          serviceFee: serviceFee !== undefined ? Number(serviceFee) : 0,
          extraChargesDesc: extraChargesDesc || 'Service & Maintenance Fee',
          hourlySeats: hSeats,
          monthlySeats: mSeats,
          yearlySeats: ySeats,
          openingTime: openingTime || '07:00',
          closingTime: closingTime || '23:00',
          status: 'PENDING', // Awaits Admin Approval
          totalSeats: calculatedTotalSeats,
          ownerId,
        },
      });

      // 1. Create Zone 1: Hourly Study Desks
      const hourlyZone = await prisma.seatZone.create({
        data: {
          name: '⏱️ Hourly Study Desks',
          description: 'Flexible hourly slots for everyday study sessions',
          libraryId: library.id,
        },
      });

      for (let i = 1; i <= hSeats; i++) {
        await prisma.seat.create({
          data: {
            seatNumber: `H-${i < 10 ? '0' + i : i}`,
            seatType: 'STANDARD',
            category: 'HOURLY',
            hourlyPrice: Number(hourlyRate),
            hasPowerSocket: true,
            hasLamp: true,
            isAvailable: true,
            libraryId: library.id,
            seatZoneId: hourlyZone.id,
          },
        });
      }

      // 2. Create Zone 2: Monthly Pass Desks (if enabled)
      if (mSeats > 0) {
        const monthlyZone = await prisma.seatZone.create({
          data: {
            name: '👑 Monthly Pass Desks',
            description: 'Dedicated reserved desks for 30-day monthly members',
            libraryId: library.id,
          },
        });

        for (let i = 1; i <= mSeats; i++) {
          await prisma.seat.create({
            data: {
              seatNumber: `M-${i < 10 ? '0' + i : i}`,
              seatType: 'PREMIUM_ERGONOMIC',
              category: 'MONTHLY',
              hourlyPrice: Number(hourlyRate),
              hasPowerSocket: true,
              hasLamp: true,
              isAvailable: true,
              libraryId: library.id,
              seatZoneId: monthlyZone.id,
            },
          });
        }
      }

      // 3. Create Zone 3: Yearly VIP Desks (if enabled)
      if (ySeats > 0) {
        const yearlyZone = await prisma.seatZone.create({
          data: {
            name: '👑 Yearly VIP Desks',
            description: 'Executive reserved study desks for 365-day VIP members',
            libraryId: library.id,
          },
        });

        for (let i = 1; i <= ySeats; i++) {
          await prisma.seat.create({
            data: {
              seatNumber: `Y-${i < 10 ? '0' + i : i}`,
              seatType: 'PRIVATE_CUBICLE',
              category: 'YEARLY',
              hourlyPrice: Number(hourlyRate),
              hasPowerSocket: true,
              hasLamp: true,
              isAvailable: true,
              libraryId: library.id,
              seatZoneId: yearlyZone.id,
            },
          });
        }
      }

      res.status(201).json({
        success: true,
        message: 'Library submitted successfully! It will be reviewed by the admin shortly.',
        library,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to create library', error: error.message });
    }
  }

  /**
   * Get all libraries owned by the logged-in owner with real-time seat occupancy status
   */
  static async getMyLibraries(req: Request, res: Response): Promise<void> {
    try {
      const { ownerId, assignedLibraryId } = await resolveActorScope(req);
      const now = new Date();
      const todayIst = getIstDateString(now);

      const libraries = await prisma.library.findMany({
        where: {
          ownerId,
          ...(assignedLibraryId ? { id: assignedLibraryId } : {}),
        },
        include: {
          seatZones: {
            include: {
              seats: {
                include: {
                  bookings: {
                    where: {
                      status: { in: ['CONFIRMED', 'CHECKED_IN', 'ACTIVE'] },
                    },
                    include: {
                      user: { select: { name: true, email: true, phone: true, avatar: true } },
                    },
                    orderBy: { createdAt: 'desc' },
                  },
                  seatLocks: {
                    where: {
                      status: 'ACTIVE',
                      expiresAt: { gt: now },
                    },
                  },
                },
                orderBy: { seatNumber: 'asc' },
              },
            },
          },
          _count: {
            select: { bookings: true, seats: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      const formatted = libraries.map((lib) => {
        const formattedZones = lib.seatZones.map((zone) => ({
          ...zone,
          seats: zone.seats.map((seat) => {
            const validBookings = (seat.bookings || []).filter((b: any) => {
              if (b.bookingType === 'MONTHLY' || b.bookingType === 'YEARLY') {
                return !b.validUntil || new Date(b.validUntil) >= now;
              }
              return (b.date || '') >= todayIst || b.status === 'CHECKED_IN';
            });
            const activeBooking =
              validBookings.find((b: any) => b.status === 'CHECKED_IN') || validBookings[0];
            const activeLock = seat.seatLocks[0];

            let computedStatus = 'AVAILABLE';
            if (!seat.isAvailable) {
              computedStatus = 'MAINTENANCE';
            } else if (activeBooking?.status === 'CHECKED_IN') {
              computedStatus = 'CHECKED_IN';
            } else if (activeBooking?.status === 'CONFIRMED' || activeBooking?.status === 'ACTIVE') {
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
            };
          }),
        }));

        const flatSeats = formattedZones.flatMap((z) => z.seats);
        const getStats = (list: any[]) => ({
          total: list.length,
          available: list.filter((s) => s.status === 'AVAILABLE').length,
          booked: list.filter((s) => s.status === 'BOOKED' || s.status === 'LOCKED').length,
          occupied: list.filter((s) => s.status === 'CHECKED_IN').length,
          maintenance: list.filter((s) => s.status === 'MAINTENANCE').length,
        });

        return {
          ...lib,
          totalSeats: flatSeats.length > 0 ? flatSeats.length : lib.totalSeats,
          photos: JSON.parse(lib.photos || '[]'),
          facilities: JSON.parse(lib.facilities || '[]'),
          seatZones: formattedZones,
          seats: flatSeats,
          categoryStats: {
            hourly: getStats(flatSeats.filter((s) => s.category === 'HOURLY' || !s.category)),
            monthly: getStats(flatSeats.filter((s) => s.category === 'MONTHLY')),
            yearly: getStats(flatSeats.filter((s) => s.category === 'YEARLY')),
            all: getStats(flatSeats),
          },
        };
      });

      res.json({
        success: true,
        libraries: formatted,
      });
    } catch (error: any) {
      if (error.message === 'NO_ASSIGNED_LIBRARY') {
        res.status(403).json({ success: false, message: 'No library assigned to this manager account.' });
        return;
      }
      res.status(500).json({ success: false, message: 'Failed to fetch owner libraries', error: error.message });
    }
  }

  /**
   * Update library details (profile, facilities, hourly pricing, membership plans, extra charges)
   */
  static async updateLibrary(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const ownerId = req.user!.id;

      const existing = await prisma.library.findFirst({
        where: { id, ownerId },
      });

      if (!existing) {
        res.status(404).json({ success: false, message: 'Library not found or unauthorized.' });
        return;
      }

      const {
        name,
        tagline,
        description,
        address,
        city,
        hourlyRate,
        dailyRate,
        monthlyRate,
        yearlyRate,
        enableMembership,
        enableMonthly,
        monthlyDetails,
        enableYearly,
        yearlyDetails,
        taxPercent,
        serviceFee,
        extraChargesDesc,
        openingTime,
        closingTime,
        facilities,
        photos,
        bannerImage,
        interiorImage,
        amenitiesImage,
      } = req.body;

      const updated = await prisma.library.update({
        where: { id },
        data: {
          ...(name && { name }),
          ...(tagline !== undefined && { tagline }),
          ...(description && { description }),
          ...(address && { address }),
          ...(city && { city }),
          ...(hourlyRate && { hourlyRate: Number(hourlyRate) }),
          ...(dailyRate !== undefined && { dailyRate: dailyRate ? Number(dailyRate) : null }),
          ...(monthlyRate !== undefined && { monthlyRate: monthlyRate ? Number(monthlyRate) : null }),
          ...(yearlyRate !== undefined && { yearlyRate: yearlyRate ? Number(yearlyRate) : null }),
          ...(enableMembership !== undefined && { enableMembership: Boolean(enableMembership) }),
          ...(enableMonthly !== undefined && { enableMonthly: Boolean(enableMonthly) }),
          ...(monthlyDetails !== undefined && { monthlyDetails }),
          ...(enableYearly !== undefined && { enableYearly: Boolean(enableYearly) }),
          ...(yearlyDetails !== undefined && { yearlyDetails }),
          ...(taxPercent !== undefined && { taxPercent: Number(taxPercent) }),
          ...(serviceFee !== undefined && { serviceFee: Number(serviceFee) }),
          ...(extraChargesDesc !== undefined && { extraChargesDesc }),
          ...(openingTime && { openingTime }),
          ...(closingTime && { closingTime }),
          ...(facilities && { facilities: JSON.stringify(facilities) }),
          ...(bannerImage !== undefined && { bannerImage }),
          ...(interiorImage !== undefined && { interiorImage }),
          ...(amenitiesImage !== undefined && { amenitiesImage }),
          ...(photos && { photos: JSON.stringify(photos) }),
        },
      });

      res.json({
        success: true,
        message: 'Library and membership details updated successfully!',
        library: updated,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to update library', error: error.message });
    }
  }

  /**
   * Add a new seat to a zone
   */
  static async addSeat(req: Request, res: Response): Promise<void> {
    try {
      const { libraryId } = req.params;
      const { seatZoneId, seatNumber, seatType, hourlyPrice, hasPowerSocket, hasLamp } = req.body;
      const ownerId = req.user!.id;

      const library = await prisma.library.findFirst({
        where: { id: libraryId, ownerId },
      });

      if (!library) {
        res.status(404).json({ success: false, message: 'Library not found or unauthorized' });
        return;
      }

      const existingSeat = await prisma.seat.findFirst({
        where: { libraryId, seatNumber },
      });

      if (existingSeat) {
        res.status(400).json({ success: false, message: `Seat ${seatNumber} already exists in this library.` });
        return;
      }

      const seat = await prisma.seat.create({
        data: {
          seatNumber,
          seatType: seatType || 'STANDARD',
          hourlyPrice: Number(hourlyPrice) || library.hourlyRate,
          hasPowerSocket: hasPowerSocket !== false,
          hasLamp: hasLamp !== false,
          isAvailable: true,
          libraryId,
          seatZoneId,
        },
      });

      // Increment totalSeats in library
      await prisma.library.update({
        where: { id: libraryId },
        data: { totalSeats: { increment: 1 } },
      });

      res.status(201).json({
        success: true,
        message: 'Seat created successfully!',
        seat,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to add seat', error: error.message });
    }
  }

  /**
   * Toggle seat maintenance availability
   */
  static async toggleSeatAvailability(req: Request, res: Response): Promise<void> {
    try {
      const { seatId } = req.params;
      const { ownerId, assignedLibraryId, isManager } = await resolveActorScope(req);

      const seat = await prisma.seat.findUnique({
        where: { id: seatId },
        include: { library: true },
      });

      const isAuthorized = seat
        ? isManager
          ? seat.libraryId === assignedLibraryId
          : req.user!.role === 'ADMIN' || seat.library.ownerId === ownerId
        : false;

      if (!seat || !isAuthorized) {
        res.status(404).json({ success: false, message: 'Seat not found or unauthorized' });
        return;
      }

      const updatedSeat = await prisma.seat.update({
        where: { id: seatId },
        data: { isAvailable: !seat.isAvailable },
      });

      res.json({
        success: true,
        message: `Seat ${updatedSeat.seatNumber} is now ${updatedSeat.isAvailable ? 'Available' : 'Under Maintenance'}`,
        seat: updatedSeat,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to toggle seat', error: error.message });
    }
  }

  /**
   * Owner & Assigned Manager Revenue & Occupancy Dashboard Metrics
   */
  static async getRevenueDashboard(req: Request, res: Response): Promise<void> {
    try {
      const { ownerId, assignedLibraryId } = await resolveActorScope(req);
      const { libraryId } = req.query;
      const targetLibraryId = assignedLibraryId || (typeof libraryId === 'string' ? libraryId : undefined);

      // Find all libraries owned by this owner (or specific library if requested/assigned)
      const libraries = await prisma.library.findMany({
        where: {
          ownerId,
          ...(targetLibraryId ? { id: targetLibraryId } : {}),
        },
        select: { id: true, name: true, totalSeats: true, lid: true },
      });

      const libraryIds = libraries.map((l) => l.id);

      // Fetch all bookings for owner's libraries
      const bookings = await prisma.booking.findMany({
        where: {
          libraryId: { in: libraryIds },
          status: { in: ['CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'ACTIVE'] },
        },
        include: {
          payment: true,
          seat: true,
          user: { select: { name: true, email: true } },
          library: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
      });

      const totalBookings = bookings.length;
      let totalGrossRevenue = 0;
      let totalOwnerEarnings = 0;
      let todayEarnings = 0;

      const todayStr = getIstDateString();

      bookings.forEach((b) => {
        if (b.payment) {
          totalGrossRevenue += b.payment.amount;
          totalOwnerEarnings += b.payment.ownerEarnings;

          if (b.date === todayStr) {
            todayEarnings += b.payment.ownerEarnings;
          }
        } else if (b.totalAmount) {
          totalGrossRevenue += b.totalAmount;
          const estNet = Math.round(b.totalAmount * 0.9 * 100) / 100;
          totalOwnerEarnings += estNet;
          if (b.date === todayStr) {
            todayEarnings += estNet;
          }
        }
      });

      // Total seats across all libraries
      const totalSeats = libraries.reduce((acc, l) => acc + l.totalSeats, 0);

      // Active bookings right now
      const now = new Date();
      const activeRightNow = bookings.filter((b) => {
        if (b.status === 'COMPLETED') return false;
        if (b.bookingType === 'MONTHLY' || b.bookingType === 'YEARLY') {
          return !b.validUntil || new Date(b.validUntil) >= now;
        }
        return (
          b.status === 'CHECKED_IN' ||
          (b.startDateTime && b.endDateTime && new Date(b.startDateTime) <= now && new Date(b.endDateTime) >= now) ||
          b.date === todayStr
        );
      }).length;

      const occupancyRate =
        totalSeats > 0 ? Math.min(100, parseFloat(((activeRightNow / totalSeats) * 100).toFixed(1))) : 0;

      res.json({
        success: true,
        metrics: {
          totalLibraries: libraries.length,
          totalSeats,
          totalBookings,
          activeRightNow,
          occupancyRate,
          totalGrossRevenue: parseFloat(totalGrossRevenue.toFixed(2)),
          totalOwnerEarnings: parseFloat(totalOwnerEarnings.toFixed(2)),
          todayEarnings: parseFloat(todayEarnings.toFixed(2)),
        },
        recentBookings: bookings.slice(0, 10),
      });
    } catch (error: any) {
      if (error.message === 'NO_ASSIGNED_LIBRARY') {
        res.status(403).json({ success: false, message: 'No library assigned to this manager account.' });
        return;
      }
      res.status(500).json({ success: false, message: 'Failed to fetch owner revenue', error: error.message });
    }
  }

  /**
   * Verify Student QR Code / Booking Pass
   */
  static async verifyQrCode(req: Request, res: Response): Promise<void> {
    try {
      const { ownerId, assignedLibraryId, isManager } = await resolveActorScope(req);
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
          OR: [
            { bookingCode: cleanCode },
            { id: cleanCode },
          ],
        },
        include: {
          user: { select: { id: true, name: true, email: true, phone: true, avatar: true, studentId: true } },
          library: { select: { id: true, name: true, ownerId: true, city: true } },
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

      // Security check: Must belong to one of the owner's libraries (or manager's assigned library)
      const isAuthorized = isManager
        ? booking.libraryId === assignedLibraryId
        : req.user!.role === 'ADMIN' || booking.library.ownerId === ownerId;

      if (!isAuthorized) {
        res.status(403).json({
          success: false,
          message: 'Access Denied: This booking pass belongs to another library branch.',
        });
        return;
      }

      const now = new Date();
      const isExpired = booking.validUntil ? now > new Date(booking.validUntil) : false;
      const daysRemaining = booking.validUntil
        ? Math.max(0, Math.ceil((new Date(booking.validUntil).getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
        : null;

      // Check today's attendance for this pass (IST date)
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
        daysRemaining,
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
          startDateTime: booking.startDateTime,
          endDateTime: booking.endDateTime,
          durationHours: booking.durationHours,
          totalAmount: booking.totalAmount,
          status: booking.status,
          checkInTime: booking.checkInTime,
          student: booking.user,
          libraryName: booking.library.name,
          seatNumber: booking.seat?.seatNumber,
          seatType: booking.seat?.seatType,
          paymentStatus: booking.payment?.paymentStatus || 'PAID',
        },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to verify QR pass', error: error.message });
    }
  }

  /**
   * Check In Student & Record Daily Attendance using verified QR booking pass
   * Security: Exactly 1 attendance mark allowed per pass per calendar day
   */
  static async checkInBooking(req: Request, res: Response): Promise<void> {
    try {
      const { ownerId, assignedLibraryId, isManager } = await resolveActorScope(req);
      const { bookingCode, bookingId } = req.body;

      let codeOrId = (bookingCode || bookingId || '').trim();
      try {
        const parsed = JSON.parse(codeOrId);
        if (parsed.code) codeOrId = parsed.code.trim();
        else if (parsed.bookingCode) codeOrId = parsed.bookingCode.trim();
        else if (parsed.id) codeOrId = parsed.id.trim();
      } catch (_) {}

      if (!codeOrId) {
        res.status(400).json({ success: false, message: 'Booking identifier is required.' });
        return;
      }

      const booking = await prisma.booking.findFirst({
        where: {
          OR: [{ bookingCode: codeOrId }, { id: codeOrId }],
        },
        include: {
          library: true,
          seat: true,
          user: { select: { id: true, name: true, email: true, phone: true } },
        },
      });

      if (!booking) {
        res.status(404).json({ success: false, message: 'Booking record not found.' });
        return;
      }

      const isAuthorized = isManager
        ? booking.libraryId === assignedLibraryId
        : req.user!.role === 'ADMIN' || booking.library.ownerId === ownerId;

      if (!isAuthorized) {
        res.status(403).json({ success: false, message: 'Unauthorized for this library.' });
        return;
      }

      if (booking.status === 'CANCELLED') {
        res.status(400).json({ success: false, message: 'Cannot check in: Booking has been cancelled.' });
        return;
      }

      const now = new Date();

      // Check pass expiry
      if (booking.validUntil && now > new Date(booking.validUntil)) {
        res.status(400).json({
          success: false,
          isExpired: true,
          message: `❌ Cannot mark attendance: Premium Pass has expired on ${new Date(booking.validUntil).toLocaleDateString()}. Please ask student to renew.`,
        });
        return;
      }

      // Check duplicate attendance for today (strictly 1 attendance per day in IST)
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
        res.status(409).json({
          success: false,
          alreadyMarkedToday: true,
          message: `⚠️ Attendance already recorded for today at ${new Date(existingAttendance.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}! Pass is valid. (Max 1 mark per day)`,
          attendance: existingAttendance,
        });
        return;
      }

      // Atomically create attendance log
      const attendance = await prisma.attendance.create({
        data: {
          bookingId: booking.id,
          userId: booking.userId,
          libraryId: booking.libraryId,
          date: todayDateStr,
          checkInTime: now,
          passType: booking.bookingType || 'HOURLY',
          seatNumber: booking.seat?.seatNumber || 'Standard',
        },
        include: {
          user: { select: { name: true, email: true, phone: true } },
          library: { select: { name: true } },
        },
      });

      // Update booking checkInTime and status
      const updated = await prisma.booking.update({
        where: { id: booking.id },
        data: {
          status: 'CHECKED_IN',
          checkInTime: now,
          isCurrentlyInside: true,
        },
      });

      res.json({
        success: true,
        message: `✅ Attendance recorded for ${attendance.user.name} on ${todayDateStr} at ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}! Desk: ${attendance.seatNumber}`,
        attendance,
        booking: updated,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Check-in failed', error: error.message });
    }
  }

  /**
   * Get Students & Attendance Data for Owner Dashboard
   * Divides cleanly into:
   * 1. Daily / Hourly Bookings
   * 2. Premium Monthly & Yearly Passes
   * 3. Complete Chronological Attendance Logs
   */
  static async getStudentsAndAttendance(req: Request, res: Response): Promise<void> {
    try {
      const { ownerId, assignedLibraryId } = await resolveActorScope(req);
      const { libraryId } = req.query;
      const targetLibraryId = assignedLibraryId || (typeof libraryId === 'string' ? libraryId : undefined);

      // Find all libraries owned by this owner (or specific library)
      const libraries = await prisma.library.findMany({
        where: {
          ownerId,
          ...(targetLibraryId ? { id: targetLibraryId } : {}),
        },
        select: { id: true, name: true },
      });
      const libraryIds = libraries.map((l) => l.id);

      // Auto-reconcile any attendances whose scheduled session or shift has expired
      await autoReconcileExpiredAttendance(libraryIds);

      // Fetch all bookings for these libraries
      const bookings = await prisma.booking.findMany({
        where: { libraryId: { in: libraryIds } },
        include: {
          user: { select: { id: true, name: true, email: true, phone: true, avatar: true, studentId: true } },
          library: { select: { id: true, name: true } },
          seat: { select: { id: true, seatNumber: true, seatType: true } },
          payment: { select: { paymentStatus: true, transactionId: true, amount: true, ownerEarnings: true } },
          attendances: { orderBy: { checkInTime: 'desc' } },
        },
        orderBy: { createdAt: 'desc' },
      });

      const now = new Date();

      // Divide into daily bookings vs premium passes
      const dailyBookings = bookings.filter(
        (b) => b.bookingType === 'HOURLY' || b.bookingType === 'DAILY'
      );

      const premiumPasses = bookings
        .filter((b) => b.bookingType === 'MONTHLY' || b.bookingType === 'YEARLY')
        .map((b) => {
          const isExpired = b.validUntil ? now > new Date(b.validUntil) : false;
          const daysRemaining = b.validUntil
            ? Math.max(0, Math.ceil((new Date(b.validUntil).getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
            : 0;
          return {
            ...b,
            isExpired,
            daysRemaining,
            totalAttendances: b.attendances.length,
            lastAttendance: b.attendances[0]?.checkInTime || null,
          };
        });

      // Fetch chronological attendance logs
      const attendanceLogs = await prisma.attendance.findMany({
        where: { libraryId: { in: libraryIds } },
        include: {
          user: { select: { id: true, name: true, email: true, phone: true, avatar: true } },
          library: { select: { id: true, name: true } },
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
      });

      res.json({
        success: true,
        dailyBookings,
        premiumPasses,
        attendanceLogs,
      });
    } catch (error: any) {
      if (error.message === 'NO_ASSIGNED_LIBRARY') {
        res.status(403).json({ success: false, message: 'No library assigned to this manager account.' });
        return;
      }
      res.status(500).json({
        success: false,
        message: 'Failed to fetch student and attendance records',
        error: error.message,
      });
    }
  }

  /**
   * Check if the Library Owner has set up their 6-digit security PIN
   */
  static async getPinStatus(req: Request, res: Response): Promise<void> {
    try {
      const ownerId = req.user!.id;
      const user = await prisma.user.findUnique({
        where: { id: ownerId },
        select: { securityPin: true },
      });

      res.json({
        success: true,
        hasPin: !!user?.securityPin,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to check PIN status', error: error.message });
    }
  }

  /**
   * Set up or update the 6-digit security PIN for the Library Owner
   */
  static async setupSecurityPin(req: Request, res: Response): Promise<void> {
    try {
      const ownerId = req.user!.id;
      const { pin } = req.body;

      if (!pin || typeof pin !== 'string' || !/^\d{6}$/.test(pin.trim())) {
        res.status(400).json({ success: false, message: 'PIN must be exactly 6 numeric digits.' });
        return;
      }

      const hashedPin = await bcrypt.hash(pin.trim(), 10);
      await prisma.user.update({
        where: { id: ownerId },
        data: { securityPin: hashedPin },
      });

      res.json({
        success: true,
        message: '6-digit Security PIN created successfully! You can now unlock your libraries.',
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to set security PIN', error: error.message });
    }
  }

  /**
   * Verify 6-digit security PIN to unlock a library card
   */
  static async verifySecurityPin(req: Request, res: Response): Promise<void> {
    try {
      const ownerId = req.user!.id;
      const { pin } = req.body;

      if (!pin || typeof pin !== 'string') {
        res.status(400).json({ success: false, verified: false, message: 'Please enter your 6-digit PIN.' });
        return;
      }

      const user = await prisma.user.findUnique({
        where: { id: ownerId },
        select: { securityPin: true },
      });

      if (!user?.securityPin) {
        res.status(400).json({
          success: false,
          verified: false,
          requiresSetup: true,
          message: 'Security PIN has not been set yet. Please create your 6-digit PIN.',
        });
        return;
      }

      const isMatch = await bcrypt.compare(pin.trim(), user.securityPin);
      if (!isMatch) {
        res.status(401).json({
          success: false,
          verified: false,
          message: 'Incorrect PIN. Please enter the correct 6-digit security PIN.',
        });
        return;
      }

      res.json({
        success: true,
        verified: true,
        message: 'Security PIN verified successfully!',
      });
    } catch (error: any) {
      res.status(500).json({ success: false, verified: false, message: 'Verification failed', error: error.message });
    }
  }

  /**
   * Forgot Security PIN - Dispatches 6-digit OTP to owner's registered email via Brevo
   */
  static async forgotSecurityPin(req: Request, res: Response): Promise<void> {
    try {
      const ownerId = req.user!.id;
      const user = await prisma.user.findUnique({
        where: { id: ownerId },
        select: { id: true, email: true, name: true },
      });

      if (!user) {
        res.status(404).json({ success: false, message: 'Owner account not found.' });
        return;
      }

      const otp = Math.floor(100000 + Math.random() * 900000).toString();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

      await prisma.user.update({
        where: { id: ownerId },
        data: {
          pinResetOtp: otp,
          pinResetExpiresAt: expiresAt,
        },
      });

      await EmailService.sendSecurityPinResetEmail({
        toEmail: user.email,
        toName: user.name,
        otp,
      });

      res.json({
        success: true,
        message: `A 6-digit verification code has been dispatched to ${user.email}. Please check your inbox.`,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to dispatch PIN reset OTP', error: error.message });
    }
  }

  /**
   * Reset Security PIN with Email OTP
   */
  static async resetSecurityPin(req: Request, res: Response): Promise<void> {
    try {
      const ownerId = req.user!.id;
      const { otp, newPin } = req.body;

      if (!otp || !newPin) {
        res.status(400).json({ success: false, message: 'OTP and new 6-digit PIN are required.' });
        return;
      }

      if (!/^\d{6}$/.test(newPin.trim())) {
        res.status(400).json({ success: false, message: 'New PIN must be exactly 6 numeric digits.' });
        return;
      }

      const user = await prisma.user.findUnique({
        where: { id: ownerId },
        select: { pinResetOtp: true, pinResetExpiresAt: true },
      });

      if (!user || !user.pinResetOtp || user.pinResetOtp !== otp.trim()) {
        res.status(400).json({ success: false, message: 'Invalid verification code. Please check your email.' });
        return;
      }

      if (user.pinResetExpiresAt && user.pinResetExpiresAt < new Date()) {
        res.status(400).json({ success: false, message: 'Verification code has expired. Please request a new one.' });
        return;
      }

      const hashedPin = await bcrypt.hash(newPin.trim(), 10);
      await prisma.user.update({
        where: { id: ownerId },
        data: {
          securityPin: hashedPin,
          pinResetOtp: null,
          pinResetExpiresAt: null,
        },
      });

      res.json({
        success: true,
        message: 'Security PIN reset successfully! You can now unlock your libraries with your new PIN.',
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to reset PIN', error: error.message });
    }
  }

  // =========================================================================
  // LIBRARY MANAGERS MANAGEMENT (Owner Appoints 1 Manager per Library)
  // =========================================================================

  /**
   * Create Library Manager (1 Manager = 1 Library)
   */
  static async createManager(req: Request, res: Response): Promise<void> {
    try {
      const ownerId = req.user!.id;
      const { name, email, password, phone, securityPin, libraryId } = req.body;

      if (!name || !email || !password || !securityPin || !libraryId) {
        res.status(400).json({
          success: false,
          message: 'Name, email, password, security PIN (6 digits), and libraryId are required.',
        });
        return;
      }

      if (!/^\d{6}$/.test(securityPin.toString().trim())) {
        res.status(400).json({
          success: false,
          message: 'Security PIN must be exactly 6 numeric digits.',
        });
        return;
      }

      const normalizedEmail = email.toLowerCase().trim();

      // Check if library belongs to owner
      const library = await prisma.library.findFirst({
        where: { id: libraryId, ownerId },
      });

      if (!library) {
        res.status(404).json({
          success: false,
          message: 'Library not found or does not belong to you.',
        });
        return;
      }

      // Check 1 Manager = 1 Library rule
      const existingLibraryManager = await prisma.user.findFirst({
        where: { assignedLibraryId: libraryId, role: 'MANAGER' },
      });

      if (existingLibraryManager) {
        res.status(400).json({
          success: false,
          message: `This library already has an assigned manager (${existingLibraryManager.name}). Each library can only have one manager.`,
        });
        return;
      }

      // Check if email already registered
      const existingUser = await prisma.user.findUnique({
        where: { email: normalizedEmail },
      });

      if (existingUser) {
        res.status(400).json({
          success: false,
          message: 'An account with this email address already exists.',
        });
        return;
      }

      const passwordHash = await bcrypt.hash(password.trim(), 10);
      const pinHash = await bcrypt.hash(securityPin.toString().trim(), 10);

      const manager = await prisma.user.create({
        data: {
          name: name.trim(),
          email: normalizedEmail,
          password: passwordHash,
          phone: phone ? phone.trim() : null,
          role: 'MANAGER',
          isApproved: true,
          approvalStatus: 'APPROVED',
          isProfileComplete: true,
          securityPin: pinHash,
          assignedLibraryId: libraryId,
          createdById: ownerId,
          avatar: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}`,
        },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          assignedLibraryId: true,
          assignedLibrary: { select: { id: true, name: true, city: true, state: true } },
          createdAt: true,
        },
      });

      res.status(201).json({
        success: true,
        message: `Library Manager "${manager.name}" created successfully and assigned to "${library.name}"!`,
        manager,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to create manager', error: error.message });
    }
  }

  /**
   * List All Managers created by this Owner
   */
  static async getManagers(req: Request, res: Response): Promise<void> {
    try {
      const ownerId = req.user!.id;

      const managers = await prisma.user.findMany({
        where: { createdById: ownerId, role: 'MANAGER' },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          assignedLibraryId: true,
          assignedLibrary: {
            select: { id: true, name: true, city: true, state: true },
          },
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      });

      res.json({ success: true, managers });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to list managers', error: error.message });
    }
  }

  /**
   * Delete a Manager
   */
  static async deleteManager(req: Request, res: Response): Promise<void> {
    try {
      const ownerId = req.user!.id;
      const { id } = req.params;

      const manager = await prisma.user.findFirst({
        where: { id, createdById: ownerId, role: 'MANAGER' },
      });

      if (!manager) {
        res.status(404).json({ success: false, message: 'Manager not found or unauthorized.' });
        return;
      }

      await prisma.user.delete({ where: { id } });

      res.json({ success: true, message: 'Library manager removed successfully.' });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to delete manager', error: error.message });
    }
  }
}
