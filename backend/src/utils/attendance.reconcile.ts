import prisma from '../config/prisma';

/**
 * Converts a YYYY-MM-DD and HH:MM string into an explicit IST (+05:30) Date,
 * guaranteeing identical behavior on both UTC cloud servers (Render) and local IST machines.
 */
export function createIstDateTime(dateStr: string, timeStr: string, addDays = 0): Date {
  const [hh, mm] = (timeStr || '00:00').split(':').map((n) => parseInt(n, 10) || 0);
  const pad = (v: number) => String(v).padStart(2, '0');
  const base = new Date(`${dateStr}T${pad(hh)}:${pad(mm)}:00+05:30`);
  if (addDays !== 0) {
    base.setUTCDate(base.getUTCDate() + addDays);
  }
  return base;
}

export function getIstDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);
}

/**
 * Automatically reconciles unclosed attendances:
 * When a student's booked slot or shift time has elapsed, automatically updates
 * checkOutTime to the scheduled slot/shift end time, checkOutType to 'AUTO_EXPIRED',
 * and clears isCurrentlyInside on the booking.
 */
export async function autoReconcileExpiredAttendance(libraryIds?: string[] | string): Promise<number> {
  try {
    const now = new Date();
    const todayStr = getIstDateString(now);

    const libFilter = libraryIds
      ? Array.isArray(libraryIds)
        ? { in: libraryIds }
        : libraryIds
      : undefined;

    const unclosed = await prisma.attendance.findMany({
      where: {
        checkOutTime: null,
        ...(libFilter ? { libraryId: libFilter } : {}),
      },
      include: {
        booking: {
          select: {
            id: true,
            bookingType: true,
            date: true,
            startTime: true,
            endTime: true,
            startDateTime: true,
            endDateTime: true,
            isCurrentlyInside: true,
            status: true,
          },
        },
      },
      take: 100,
    });

    if (unclosed.length === 0) return 0;

    let reconciledCount = 0;

    for (const att of unclosed) {
      const b = att.booking;
      if (!b) {
        const fallbackExit = new Date(att.checkInTime.getTime() + 4 * 60 * 60 * 1000);
        if (now > fallbackExit) {
          await prisma.attendance.update({
            where: { id: att.id },
            data: {
              checkOutTime: fallbackExit,
              checkOutType: 'AUTO_EXPIRED',
              durationMinutes: 240,
              manualExitNotes: 'Auto-exited: Session elapsed',
            },
          });
          reconciledCount++;
        }
        continue;
      }

      let shouldAutoExit = false;
      let calculatedExitTime: Date = now;

      const isOvernight = Boolean(b.startTime && b.endTime && b.endTime <= b.startTime);

      if (b.bookingType === 'HOURLY' || b.bookingType === 'DAILY') {
        if (b.endTime) {
          const istSlotEnd = createIstDateTime(att.date, b.endTime, isOvernight ? 1 : 0);
          if (now > istSlotEnd) {
            shouldAutoExit = true;
            calculatedExitTime = istSlotEnd;
          }
        } else if (att.date < todayStr) {
          shouldAutoExit = true;
          calculatedExitTime = new Date(att.checkInTime.getTime() + 2 * 60 * 60 * 1000);
        } else if (b.endDateTime && now > new Date(b.endDateTime)) {
          shouldAutoExit = true;
          calculatedExitTime = new Date(b.endDateTime);
        }
      } else {
        // MONTHLY or YEARLY pass with daily recurring shift
        if (b.endTime) {
          const shiftEnd = createIstDateTime(att.date, b.endTime, isOvernight ? 1 : 0);
          if (now > shiftEnd) {
            shouldAutoExit = true;
            calculatedExitTime = shiftEnd;
          }
        } else if (att.date < todayStr) {
          shouldAutoExit = true;
          calculatedExitTime = new Date(att.checkInTime.getTime() + 8 * 60 * 60 * 1000);
        }
      }

      if (shouldAutoExit) {
        const diffMs = calculatedExitTime.getTime() - att.checkInTime.getTime();
        const durationMinutes = Math.max(15, Math.round(diffMs / (1000 * 60)));

        await prisma.attendance.update({
          where: { id: att.id },
          data: {
            checkOutTime: calculatedExitTime,
            checkOutType: 'AUTO_EXPIRED',
            durationMinutes,
            manualExitNotes: 'Auto-exited: Shift schedule completed',
          },
        });

        if (b.isCurrentlyInside || (b.bookingType === 'HOURLY' && b.status === 'CHECKED_IN')) {
          await prisma.booking.update({
            where: { id: b.id },
            data: {
              isCurrentlyInside: false,
              checkOutTime: calculatedExitTime,
              checkOutType: 'AUTO_EXPIRED',
              ...(b.bookingType === 'HOURLY' ? { status: 'COMPLETED' } : {}),
            },
          });
        }

        reconciledCount++;
      }
    }

    return reconciledCount;
  } catch (err) {
    console.error('Error during autoReconcileExpiredAttendance:', err);
    return 0;
  }
}
