import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { toast } from 'react-toastify';
import api from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import MobileScannerModal from '../components/MobileScannerModal';
import {
  Building2,
  Lock,
  Unlock,
  Camera,
  Armchair,
  Users,
  CheckCircle2,
  Calendar,
  Clock,
  ShieldCheck,
  AlertCircle,
  Search,
  CalendarCheck,
  QrCode,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Crown,
  LogOut,
  ChevronRight,
  Loader2,
  X,
  MapPin,
  History,
  Archive,
  RefreshCw,
  Plug,
  Lamp,
  UserCheck,
} from 'lucide-react';

interface MobileManagerScreenProps {
  onOpenAuth: () => void;
  activeTab?: string;
  onNavigateTab?: (tab: string) => void;
  onLogout?: () => void;
}

export const MobileManagerScreen: React.FC<MobileManagerScreenProps> = ({
  onOpenAuth,
  activeTab = 'manager_dashboard',
  onNavigateTab,
  onLogout,
}) => {
  const { user, logout } = useAuth();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  const [library, setLibrary] = useState<any>(null);
  const [managerInfo, setManagerInfo] = useState<any>(null);
  const [todayCheckIns, setTodayCheckIns] = useState(0);
  const [recentAttendance, setRecentAttendance] = useState<any[]>([]);
  const [activeBookingsCount, setActiveBookingsCount] = useState(0);
  const [dashboardMetrics, setDashboardMetrics] = useState<any>(null);
  const [isOldRecordsModalOpen, setIsOldRecordsModalOpen] = useState(false);

  // Old Bookings Archive State
  const [isOldBookingsModalOpen, setIsOldBookingsModalOpen] = useState(false);
  const [oldBookingsDays, setOldBookingsDays] = useState<any[]>([]);
  const [loadingOldBookings, setLoadingOldBookings] = useState(false);
  const [expandedDate, setExpandedDate] = useState<string | null>(null);

  // PIN Unlock state (persisted in sessionStorage for smooth tab switching)
  const unlockStorageKey = user?.id ? `libspace_mgr_unlocked_${user.id}` : 'libspace_mgr_unlocked';
  const [isUnlocked, setIsUnlocked] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(unlockStorageKey) === 'true';
    } catch {
      return false;
    }
  });
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [verifyingPin, setVerifyingPin] = useState(false);

  // Sub-view in dashboard
  const [branchSubView, setBranchSubView] = useState<'metrics' | 'seats' | 'students'>('metrics');
  const [selectedSeatForAction, setSelectedSeatForAction] = useState<any | null>(null);
  const [seatActionLoading, setSeatActionLoading] = useState(false);

  // Bookings Tab state
  const [dailyBookingsList, setDailyBookingsList] = useState<any[]>([]);
  const [allBookingsList, setAllBookingsList] = useState<any[]>([]);
  const [bookingScope, setBookingScope] = useState<'today' | 'all' | 'passes'>('all');
  const [bookingSearch, setBookingSearch] = useState('');
  const [bookingFilterType, setBookingFilterType] = useState('ALL');
  const [expandedBookingDates, setExpandedBookingDates] = useState<string[]>([]);

  // Attendance Tab state
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [attendanceSearch, setAttendanceSearch] = useState('');
  const [expandedAttendanceDates, setExpandedAttendanceDates] = useState<string[]>([]);
  const [checkingOutAttId, setCheckingOutAttId] = useState<string | null>(null);

  // Users Tab state
  const [usersList, setUsersList] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<any | null>(null);

  const isFetchingRef = useRef(false);

  const fetchManagerData = useCallback(async (silent = false) => {
    if (!user || (user.role !== 'MANAGER' && user.role !== 'ADMIN')) {
      setLoading(false);
      return;
    }
    if (isFetchingRef.current && silent) return;
    isFetchingRef.current = true;

    if (!silent && !library) setLoading(true);
    else setRefreshing(true);

    try {
      // Fetch from the exact same Owner APIs (backend scopes strictly to Manager's assigned library)
      const [libsRes, dashMetricsRes, studentsRes] = await Promise.allSettled([
        api.get('/owner/my-libraries'),
        api.get('/owner/dashboard'),
        api.get('/owner/students-and-attendance'),
      ]);

      const libsSuccess =
        libsRes.status === 'fulfilled' &&
        libsRes.value.data?.success &&
        Array.isArray(libsRes.value.data.libraries) &&
        libsRes.value.data.libraries.length > 0;

      if (libsSuccess) {
        const assignedLib = libsRes.value.data.libraries[0];
        setLibrary(assignedLib);
        setLoadError(null);
        setLastSyncedAt(new Date());

        const ownerMetrics =
          dashMetricsRes.status === 'fulfilled' && dashMetricsRes.value.data?.success
            ? dashMetricsRes.value.data.metrics
            : null;

        const daily =
          studentsRes.status === 'fulfilled' && studentsRes.value.data?.success
            ? studentsRes.value.data.dailyBookings || []
            : [];
        const premium =
          studentsRes.status === 'fulfilled' && studentsRes.value.data?.success
            ? studentsRes.value.data.premiumPasses || []
            : [];
        const attLogs =
          studentsRes.status === 'fulfilled' && studentsRes.value.data?.success
            ? studentsRes.value.data.attendanceLogs || []
            : [];

        const combinedBookings = [...daily, ...premium].sort(
          (a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );

        setAllBookingsList(combinedBookings);
        setRecentAttendance(attLogs);

        const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
        const currentMonthKey = todayStr.slice(0, 7);
        const [curY, curM] = currentMonthKey.split('-');
        const monthNames = [
          'January', 'February', 'March', 'April', 'May', 'June',
          'July', 'August', 'September', 'October', 'November', 'December',
        ];
        const currentMonthName = `${monthNames[parseInt(curM, 10) - 1] || curM} ${curY}`;

        // Compute monthly net, today's payout, and archived months from combined bookings (matching Owner logic)
        let currentMonthRevenue = 0;
        let currentMonthGrossRevenue = 0;
        let todayRevenue = 0;
        let todayGrossRevenue = 0;
        let totalBranchNetEarnings = 0;
        const oldRecordsMap = new Map<string, { net: number; gross: number; count: number }>();

        const paidBookings = combinedBookings.filter((b: any) =>
          ['CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'ACTIVE'].includes(b.status)
        );

        paidBookings.forEach((b: any) => {
          const gross = b.payment?.amount ?? b.totalAmount ?? 0;
          const net = b.payment?.ownerEarnings ?? Math.round(gross * 0.9 * 100) / 100;
          const bDateStr =
            b.date ||
            (b.createdAt ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(b.createdAt)) : '');
          const bMonthKey = bDateStr ? bDateStr.slice(0, 7) : currentMonthKey;

          totalBranchNetEarnings += net;
          if (bDateStr === todayStr) {
            todayRevenue += net;
            todayGrossRevenue += gross;
          }
          if (bMonthKey === currentMonthKey) {
            currentMonthRevenue += net;
            currentMonthGrossRevenue += gross;
          } else if (bMonthKey < currentMonthKey) {
            const cur = oldRecordsMap.get(bMonthKey) || { net: 0, gross: 0, count: 0 };
            cur.net += net;
            cur.gross += gross;
            cur.count += 1;
            oldRecordsMap.set(bMonthKey, cur);
          }
        });

        const oldRecords = Array.from(oldRecordsMap.entries())
          .map(([mKey, data]) => {
            const [y, m] = mKey.split('-');
            return {
              monthKey: mKey,
              label: `${monthNames[parseInt(m, 10) - 1] || mKey} ${y}`,
              totalRevenue: Math.round(data.net * 100) / 100,
              grossRevenue: Math.round(data.gross * 100) / 100,
              bookingsCount: data.count,
            };
          })
          .sort((a, b) => b.monthKey.localeCompare(a.monthKey));

        const totalSeatsCount = assignedLib.seats?.length || assignedLib.totalSeats || ownerMetrics?.totalSeats || 0;
        const seatActiveCount = (assignedLib.seats || []).filter(
          (s: any) => s.status === 'CHECKED_IN' || s.status === 'BOOKED'
        ).length;
        const occupiedCount = seatActiveCount > 0 ? seatActiveCount : ownerMetrics?.activeRightNow ?? 0;
        const occRate =
          totalSeatsCount > 0
            ? Math.min(100, Math.round((occupiedCount / totalSeatsCount) * 100))
            : ownerMetrics?.occupancyRate ?? 0;

        setTodayCheckIns(attLogs.filter((a: any) => a.date === todayStr).length);
        setActiveBookingsCount(occupiedCount);
        setDashboardMetrics({
          todayRevenue: ownerMetrics?.todayEarnings ?? Math.round(todayRevenue * 100) / 100,
          todayGrossRevenue: Math.round(todayGrossRevenue * 100) / 100,
          currentMonthRevenue: Math.round(currentMonthRevenue * 100) / 100,
          currentMonthGrossRevenue: Math.round(currentMonthGrossRevenue * 100) / 100,
          totalBranchNetEarnings: ownerMetrics?.totalOwnerEarnings ?? Math.round(totalBranchNetEarnings * 100) / 100,
          currentMonthName,
          totalSeats: totalSeatsCount,
          onlineSeats: (assignedLib.seats || []).filter((s: any) => s.isAvailable !== false).length || totalSeatsCount,
          occupiedSeats: occupiedCount,
          occupancyRate: occRate,
          oldRecords,
        });

        setDailyBookingsList(
          combinedBookings.filter(
            (b: any) =>
              b.date === todayStr ||
              b.status === 'CHECKED_IN' ||
              ((b.bookingType === 'MONTHLY' || b.bookingType === 'YEARLY') &&
                ['CONFIRMED', 'CHECKED_IN', 'ACTIVE'].includes(b.status) &&
                (!b.validUntil || new Date(b.validUntil) >= new Date()))
          )
        );

        // Deduplicate branch students from bookings (matching Owner Student Directory)
        const studentMap = new Map<string, any>();
        combinedBookings.forEach((b: any) => {
          if (!b.user) return;
          const sid = b.user.id || b.user.email || b.user.phone;
          if (!studentMap.has(sid)) {
            studentMap.set(sid, {
              ...b.user,
              totalBookings: 0,
              lastVisit: b.createdAt,
              lastSeatNumber: b.seat?.seatNumber || 'N/A',
              bookingStatus: b.status,
            });
          }
          studentMap.get(sid).totalBookings += 1;
        });
        setUsersList(Array.from(studentMap.values()));
      } else {
        // Fallback to /manager/dashboard if owner endpoint returned unavailable
        const [mgrDashRes, mgrUsersRes] = await Promise.allSettled([
          api.get('/manager/dashboard'),
          api.get('/manager/users'),
        ]);
        if (mgrDashRes.status === 'fulfilled' && mgrDashRes.value.data?.success) {
          const d = mgrDashRes.value.data;
          setLibrary(d.library);
          setManagerInfo(d.manager);
          setTodayCheckIns(d.todayCheckIns || 0);
          setActiveBookingsCount(d.activeBookings || 0);
          setDashboardMetrics(d.metrics || null);
          if (Array.isArray(d.allBookings)) setAllBookingsList(d.allBookings);
          if (Array.isArray(d.recentAttendance)) setRecentAttendance(d.recentAttendance);
          setLoadError(null);
          setLastSyncedAt(new Date());
          if (mgrUsersRes.status === 'fulfilled' && mgrUsersRes.value.data?.success) {
            setUsersList(mgrUsersRes.value.data.students || []);
          }
        } else {
          const errMsg =
            libsRes.status === 'fulfilled'
              ? libsRes.value.data?.message
              : (libsRes.reason as any)?.response?.data?.message ||
                ((libsRes.reason as any)?.code === 'ECONNABORTED'
                  ? 'Server took too long to respond. Tap Retry.'
                  : 'Failed to load live dashboard data.');
          if (!library || !silent) {
            setLoadError(errMsg || 'Unable to sync manager dashboard.');
          }
        }
      }
    } catch (err: any) {
      if (!silent) {
        setLoadError(err?.message || 'Failed to load manager portal data.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
      isFetchingRef.current = false;
    }
  }, [user, library]);

  const fetchOldBookings = async () => {
    setLoadingOldBookings(true);
    try {
      const res = await api.get('/manager/bookings/old');
      if (res.data?.success) {
        setOldBookingsDays(res.data.days || []);
        if (res.data.days?.length > 0) {
          setExpandedDate(res.data.days[0].date);
        }
      } else {
        toast.error(res.data?.message || 'Failed to load archived bookings.');
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to load archived bookings.');
    } finally {
      setLoadingOldBookings(false);
    }
  };

  // Initial fetch on user change
  useEffect(() => {
    if (user?.role === 'MANAGER' || user?.role === 'ADMIN') {
      fetchManagerData(false);
    }
  }, [user?.id, user?.role]);

  // Silent background refresh whenever switching tabs or sub-views
  useEffect(() => {
    if (library && (user?.role === 'MANAGER' || user?.role === 'ADMIN')) {
      fetchManagerData(true);
    }
  }, [activeTab, branchSubView]);

  // Auto-polling every 20 seconds + foreground resume refresh
  useEffect(() => {
    if (!user || (user.role !== 'MANAGER' && user.role !== 'ADMIN')) return;

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchManagerData(true);
      }
    }, 20000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchManagerData(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleVisibility);
    };
  }, [user, fetchManagerData]);

  // Reset open modals whenever switching tabs
  useEffect(() => {
    setIsOldBookingsModalOpen(false);
    setIsPinModalOpen(false);
    setIsOldRecordsModalOpen(false);
    setSelectedStudent(null);
    setSelectedSeatForAction(null);
  }, [activeTab]);

  // Sync unlock state to sessionStorage
  const setConsoleUnlocked = (unlocked: boolean) => {
    setIsUnlocked(unlocked);
    try {
      if (unlocked) sessionStorage.setItem(unlockStorageKey, 'true');
      else sessionStorage.removeItem(unlockStorageKey);
    } catch {}
  };

  // Handle PIN Unlock
  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput || pinInput.length !== 6) {
      toast.error('PIN must be exactly 6 digits.');
      return;
    }

    setVerifyingPin(true);
    try {
      const res = await api.post('/manager/verify-pin', { pin: pinInput.trim() });
      if (res.data.success) {
        toast.success('Branch console unlocked! 🔓');
        setConsoleUnlocked(true);
        setIsPinModalOpen(false);
        setPinInput('');
        fetchManagerData(true);
      } else {
        toast.error(res.data.message || 'Incorrect PIN');
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Incorrect PIN.');
    } finally {
      setVerifyingPin(false);
    }
  };

  // Toggle seat maintenance availability
  const handleToggleSeat = async (seatId: string) => {
    setSeatActionLoading(true);
    try {
      const res = await api.patch(`/owner/seats/${seatId}/toggle`);
      if (res.data.success) {
        toast.success(res.data.message || 'Desk status updated! ✅');
        setSelectedSeatForAction(null);
        await fetchManagerData(true);
      } else {
        toast.error(res.data.message || 'Failed to toggle desk');
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Error updating desk status.');
    } finally {
      setSeatActionLoading(false);
    }
  };

  // Check-In student directly from Pass / Seat Inspector / Manual Bar
  const handleVerifyAndCheckIn = async (codeToVerify: string) => {
    const raw = codeToVerify.trim();
    if (!raw) {
      toast.error('Please enter a valid Booking Pass Code.');
      return;
    }

    let code = raw;
    try {
      const parsed = JSON.parse(raw);
      if (parsed.code) code = parsed.code.trim();
      else if (parsed.bookingCode) code = parsed.bookingCode.trim();
      else if (parsed.id) code = parsed.id.trim();
    } catch (_) {}

    setVerifyingCode(true);
    setSeatActionLoading(true);
    try {
      const verifyRes = await api.post('/owner/verify-qr', { bookingCode: code });
      if (verifyRes.data.success && verifyRes.data.booking) {
        const checkInRes = await api.post('/owner/check-in', { bookingCode: code });
        if (checkInRes.data.success) {
          toast.success(
            checkInRes.data.alreadyMarked
              ? checkInRes.data.message
              : `Check-In Recorded! ✅ ${verifyRes.data.booking.student?.name || 'Student'}`
          );
          setManualCode('');
          setSelectedSeatForAction(null);
          await fetchManagerData(true);
        } else {
          toast.error(checkInRes.data.message || 'Check-in failed');
        }
      } else {
        toast.error(verifyRes.data.message || 'Invalid Pass Code');
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Verification or Check-In failed.');
    } finally {
      setVerifyingCode(false);
      setSeatActionLoading(false);
    }
  };

  // Manager Manual Check-Out for student still inside
  const handleManagerCheckOut = async (attendanceOrBookingId: string) => {
    setCheckingOutAttId(attendanceOrBookingId);
    setSeatActionLoading(true);
    try {
      const res = await api.post(`/manager/attendance/${attendanceOrBookingId}/checkout`);
      if (res.data?.success) {
        toast.success(res.data.message || 'Student checked out! 👋');
        setSelectedSeatForAction(null);
        await fetchManagerData(true);
      } else {
        toast.error(res.data?.message || 'Check-out failed');
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Error checking out student.');
    } finally {
      setCheckingOutAttId(null);
      setSeatActionLoading(false);
    }
  };

  // Bookings filtering + grouping by date (Owner-parity Date Folders)
  const filteredBookings = useMemo(() => {
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const now = new Date();

    const baseList =
      bookingScope === 'today'
        ? allBookingsList.filter(
            (b) =>
              b.date === todayStr ||
              b.status === 'CHECKED_IN' ||
              ((b.bookingType === 'MONTHLY' || b.bookingType === 'YEARLY') &&
                ['CONFIRMED', 'CHECKED_IN', 'ACTIVE'].includes(b.status) &&
                (!b.validUntil || new Date(b.validUntil) >= now))
          )
        : bookingScope === 'passes'
        ? allBookingsList.filter((b) => b.bookingType === 'MONTHLY' || b.bookingType === 'YEARLY')
        : allBookingsList.length > 0
        ? allBookingsList
        : dailyBookingsList;

    return baseList.filter((b) => {
      const q = bookingSearch.trim().toLowerCase();
      const matchesQuery =
        !q ||
        b.bookingCode?.toLowerCase().includes(q) ||
        b.user?.name?.toLowerCase().includes(q) ||
        b.user?.phone?.includes(q) ||
        String(b.seat?.seatNumber || '').toLowerCase().includes(q);

      const matchesType =
        bookingFilterType === 'ALL' ||
        (b.bookingType || 'HOURLY').toUpperCase() === bookingFilterType;

      return matchesQuery && matchesType;
    });
  }, [allBookingsList, dailyBookingsList, bookingScope, bookingSearch, bookingFilterType]);

  const groupedBookings = useMemo(() => {
    const groups: { [dateStr: string]: any[] } = {};
    filteredBookings.forEach((b) => {
      const dateKey =
        b.date ||
        (b.createdAt
          ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(b.createdAt))
          : 'Other');
      if (!groups[dateKey]) groups[dateKey] = [];
      groups[dateKey].push(b);
    });

    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

    return Object.entries(groups)
      .sort(([dateA], [dateB]) => dateB.localeCompare(dateA))
      .map(([date, items]) => {
        const isToday = date === todayStr;
        const totalRev = items.reduce(
          (sum, item) => sum + (item.payment?.ownerEarnings ?? item.payment?.amount ?? item.totalAmount ?? 0),
          0
        );
        let formattedDate = date;
        try {
          const parsed = new Date(date);
          if (!isNaN(parsed.getTime())) {
            formattedDate = parsed.toLocaleDateString('en-GB', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            });
          }
        } catch (_) {}
        return {
          date,
          formattedDate,
          count: items.length,
          totalRev: Math.round(totalRev),
          items,
          isToday,
        };
      });
  }, [filteredBookings]);

  useEffect(() => {
    if (groupedBookings.length > 0 && expandedBookingDates.length === 0) {
      setExpandedBookingDates([groupedBookings[0].date]);
    }
  }, [groupedBookings]);

  // Attendance filtering + grouping by date
  const filteredAttendance = useMemo(() => {
    const q = attendanceSearch.trim().toLowerCase();
    return recentAttendance.filter((log) => {
      if (!q) return true;
      return (
        log.user?.name?.toLowerCase().includes(q) ||
        log.user?.phone?.includes(q) ||
        log.booking?.bookingCode?.toLowerCase().includes(q) ||
        String(log.seatNumber || log.booking?.seat?.seatNumber || '').toLowerCase().includes(q)
      );
    });
  }, [recentAttendance, attendanceSearch]);

  const groupedAttendance = useMemo(() => {
    const groups: { [dateStr: string]: any[] } = {};
    filteredAttendance.forEach((log) => {
      const dateKey =
        log.date ||
        new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(log.checkInTime));
      if (!groups[dateKey]) groups[dateKey] = [];
      groups[dateKey].push(log);
    });

    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

    return Object.entries(groups)
      .sort(([dateA], [dateB]) => dateB.localeCompare(dateA))
      .map(([date, items]) => {
        const parsed = new Date(date);
        const formattedDate = !isNaN(parsed.getTime())
          ? parsed.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
          : date;
        return {
          date,
          formattedDate,
          count: items.length,
          items,
          isToday: date === todayStr,
        };
      });
  }, [filteredAttendance]);

  useEffect(() => {
    if (groupedAttendance.length > 0 && expandedAttendanceDates.length === 0) {
      setExpandedAttendanceDates([groupedAttendance[0].date]);
    }
  }, [groupedAttendance]);

  // Filtered Users
  const filteredUsers = useMemo(() => {
    return usersList.filter((u) => {
      const q = userSearch.trim().toLowerCase();
      return (
        !q ||
        u.name?.toLowerCase().includes(q) ||
        u.phone?.includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.studentId?.toLowerCase().includes(q)
      );
    });
  }, [usersList, userSearch]);

  // Accurate metrics directly from synced backend payload
  const branchMetrics = useMemo(() => {
    if (!library) return dashboardMetrics || null;
    const totalSeats = library.seats?.length || library.totalSeats || dashboardMetrics?.totalSeats || 0;
    const occupiedSeats =
      dashboardMetrics?.occupiedSeats ??
      (library.seats?.filter((s: any) => s.status === 'CHECKED_IN' || s.status === 'BOOKED').length || activeBookingsCount || 0);
    const occupancyRate =
      dashboardMetrics?.occupancyRate ??
      (totalSeats > 0 ? Math.min(100, Math.round((occupiedSeats / totalSeats) * 100)) : 0);

    return {
      currentMonthRevenue: dashboardMetrics?.currentMonthRevenue ?? 0,
      currentMonthGrossRevenue: dashboardMetrics?.currentMonthGrossRevenue ?? 0,
      totalBranchNetEarnings: dashboardMetrics?.totalBranchNetEarnings ?? 0,
      todayRevenue: dashboardMetrics?.todayRevenue ?? 0,
      todayGrossRevenue: dashboardMetrics?.todayGrossRevenue ?? 0,
      activeNow: occupiedSeats,
      occupancyRate,
      totalSeats,
      onlineSeats:
        dashboardMetrics?.onlineSeats ??
        (library.seats?.filter((s: any) => s.isAvailable !== false).length || 0),
      currentMonthName: dashboardMetrics?.currentMonthName,
    };
  }, [library, dashboardMetrics, activeBookingsCount]);

  // Categorized seats
  const seatCategories = useMemo(() => {
    if (!library) return [];

    if (library.seatZones && library.seatZones.some((z: any) => (z.seats?.length || 0) > 0)) {
      return library.seatZones
        .filter((z: any) => (z.seats?.length || 0) > 0)
        .map((zone: any) => {
          let icon = 'clock';
          let tag = 'HOURLY';
          const nameLower = (zone.name || '').toLowerCase();
          if (nameLower.includes('yearly') || nameLower.includes('vip')) {
            icon = 'crown_yearly';
            tag = 'YEARLY VIP';
          } else if (nameLower.includes('monthly') || nameLower.includes('pass')) {
            icon = 'crown_monthly';
            tag = 'MONTHLY PASS';
          }
          return {
            id: zone.id,
            name: zone.name,
            icon,
            tag,
            seats: zone.seats || [],
          };
        });
    }

    const allSeats = library.seats || [];
    if (allSeats.length === 0) return [];

    const hourlySeats = allSeats.filter((s: any) => {
      const cat = (s.category || '').toUpperCase();
      const num = s.seatNumber || '';
      return (
        cat === 'HOURLY' ||
        num.startsWith('H-') ||
        (!num.startsWith('M-') && !num.startsWith('Y-') && cat !== 'MONTHLY' && cat !== 'YEARLY')
      );
    });

    const monthlySeats = allSeats.filter((s: any) => {
      const cat = (s.category || '').toUpperCase();
      const num = s.seatNumber || '';
      return cat === 'MONTHLY' || num.startsWith('M-');
    });

    const yearlySeats = allSeats.filter((s: any) => {
      const cat = (s.category || '').toUpperCase();
      const num = s.seatNumber || '';
      return cat === 'YEARLY' || num.startsWith('Y-');
    });

    const groups: any[] = [];
    if (hourlySeats.length > 0) {
      groups.push({ id: 'cat_hourly', name: '⏱️ Hourly Study Desks', icon: 'clock', tag: 'HOURLY', seats: hourlySeats });
    }
    if (monthlySeats.length > 0) {
      groups.push({ id: 'cat_monthly', name: '👑 Monthly Pass Desks', icon: 'crown_monthly', tag: 'MONTHLY PASS', seats: monthlySeats });
    }
    if (yearlySeats.length > 0) {
      groups.push({ id: 'cat_yearly', name: '👑 Yearly VIP Desks', icon: 'crown_yearly', tag: 'YEARLY VIP', seats: yearlySeats });
    }

    return groups.length > 0
      ? groups
      : [{ id: 'cat_default', name: 'Standard Seating Desks', icon: 'clock', tag: 'STANDARD', seats: allSeats }];
  }, [library]);

  if (loading && !library) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-3">
        <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
        <p className="text-xs font-bold text-slate-400">Loading Manager Console...</p>
      </div>
    );
  }

  if (!library && loadError) {
    return (
      <div className="p-8 text-center bg-slate-900 border border-slate-800 rounded-3xl space-y-4 my-8 mx-4 text-xs">
        <AlertCircle className="w-12 h-12 text-amber-400 mx-auto" />
        <h3 className="text-base font-extrabold text-white">Connection Timeout / Sync Issue</h3>
        <p className="text-slate-400 leading-relaxed">{loadError}</p>
        <button
          type="button"
          onClick={() => fetchManagerData(false)}
          className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold cursor-pointer transition active:scale-95 inline-flex items-center gap-2"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Retry Loading Console</span>
        </button>
      </div>
    );
  }

  if (!library) {
    return (
      <div className="p-8 text-center bg-slate-900 border border-slate-800 rounded-3xl space-y-4 my-8 mx-4 text-xs">
        <Building2 className="w-12 h-12 text-slate-600 mx-auto" />
        <h3 className="text-base font-extrabold text-white">No Library Assigned</h3>
        <p className="text-slate-400 leading-relaxed">
          Your manager account does not have an assigned library branch yet. Please contact the library owner to assign a branch to your account.
        </p>
        <button
          type="button"
          onClick={() => {
            logout();
            onLogout?.();
          }}
          className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl font-bold cursor-pointer transition active:scale-95"
        >
          Sign Out
        </button>
      </div>
    );
  }

  const syncTimeLabel = lastSyncedAt
    ? lastSyncedAt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : 'Live';

  // Reusable Live Sync Bar
  const renderLiveSyncBar = () => (
    <div className="flex items-center justify-between px-1">
      <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
        <span>Live Sync • {syncTimeLabel}</span>
      </div>
      <button
        type="button"
        onClick={() => fetchManagerData(true)}
        disabled={refreshing}
        className="px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-800 hover:border-emerald-500/40 text-emerald-400 font-bold text-[10px] flex items-center gap-1 transition active:scale-95 cursor-pointer disabled:opacity-60"
      >
        <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
        <span>{refreshing ? 'Syncing...' : 'Refresh'}</span>
      </button>
    </div>
  );

  // =========================================================================
  // TAB 1: MANAGER DASHBOARD
  // =========================================================================
  const renderDashboardTab = () => (
    <div className="space-y-4 pb-28 px-4 pt-3 text-xs">
      {/* Manager Header Banner */}
      <div className="p-4 rounded-3xl bg-gradient-to-r from-emerald-950/80 via-slate-900 to-teal-950/80 border border-emerald-500/30 flex items-center justify-between shadow-xl">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
            <Building2 className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-black uppercase text-emerald-400 tracking-wider">
                Assigned Branch
              </span>
              <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-bold">
                {library.lid || 'Manager'}
              </span>
            </div>
            <h2 className="text-base font-black text-white truncate">{library.name}</h2>
            <span className="text-[10px] text-slate-400 truncate block">{library.city}, {library.state}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => fetchManagerData(true)}
          disabled={refreshing}
          className="p-2 rounded-xl bg-slate-900/90 border border-slate-800 text-emerald-400 hover:bg-slate-800 transition active:scale-95 shrink-0 cursor-pointer"
          title="Refresh Live Data"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Quick Glance Stats Even Before PIN Unlock? Keep gated cleanly under PIN */}
      {!isUnlocked ? (
        <div className="p-6 bg-slate-900 border border-slate-800 rounded-3xl space-y-4 text-center shadow-xl">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto text-amber-400">
            <Lock className="w-7 h-7" />
          </div>

          <div className="space-y-1">
            <h3 className="text-sm font-black text-white">{library.name} is Locked 🔒</h3>
            <p className="text-slate-400 text-[11px] leading-relaxed max-w-xs mx-auto">
              Enter your 6-digit Manager Security PIN to view live revenue, seat map, attendance & student records.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setIsPinModalOpen(true)}
            className="w-full py-3.5 bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl font-bold shadow-lg shadow-emerald-950/40 active:scale-95 transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            <span>Enter 6-Digit PIN to Unlock Branch</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4 animate-slide-up">
          {/* Branch Top Bar */}
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <button
              type="button"
              onClick={() => setConsoleUnlocked(false)}
              className="text-amber-400 font-bold flex items-center gap-1.5 text-xs hover:underline cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Lock Console</span>
            </button>

            <div className="flex items-center gap-2">
              <span className="text-[10px] text-slate-400 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                {syncTimeLabel}
              </span>
              <span className="px-2 py-0.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-mono font-bold text-[10px] flex items-center gap-1">
                <Unlock className="w-3 h-3 text-emerald-400" />
                <span>Unlocked</span>
              </span>
            </div>
          </div>

          {/* Branch Details Header */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 space-y-1 shadow-xl">
            <h2 className="text-lg font-black text-white">{library.name}</h2>
            <p className="text-[11px] text-slate-400">
              📍 {library.address}, {library.city}, {library.state}
            </p>
          </div>

          {/* Branch Sub-view Toggle */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-900 rounded-2xl border border-slate-800 text-center font-bold text-[11px]">
            <button
              type="button"
              onClick={() => setBranchSubView('metrics')}
              className={`py-1.5 rounded-xl transition cursor-pointer ${
                branchSubView === 'metrics' ? 'bg-amber-600 text-white shadow' : 'text-slate-400'
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setBranchSubView('seats')}
              className={`py-1.5 rounded-xl transition cursor-pointer ${
                branchSubView === 'seats' ? 'bg-amber-600 text-white shadow' : 'text-slate-400'
              }`}
            >
              Seat Map
            </button>
            <button
              type="button"
              onClick={() => setBranchSubView('students')}
              className={`py-1.5 rounded-xl transition cursor-pointer ${
                branchSubView === 'students' ? 'bg-amber-600 text-white shadow' : 'text-slate-400'
              }`}
            >
              Students
            </button>
          </div>

          {/* Sub-view 1: Branch Metrics & Overview */}
          {branchSubView === 'metrics' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-1">
                  <span className="text-[9px] text-slate-400 uppercase font-bold">This Month Net</span>
                  <div className="text-lg font-black text-emerald-400">
                    ₹{(branchMetrics?.currentMonthRevenue ?? 0).toLocaleString('en-IN')}
                  </div>
                  <span className="text-[9px] text-slate-500 block">
                    {branchMetrics?.currentMonthName || 'Month'} • Total Net: ₹{(branchMetrics?.totalBranchNetEarnings ?? 0).toLocaleString('en-IN')}
                  </span>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-1">
                  <span className="text-[9px] text-slate-400 uppercase font-bold">Today's Payout</span>
                  <div className="text-lg font-black text-white">
                    ₹{(branchMetrics?.todayRevenue ?? 0).toLocaleString('en-IN')}
                  </div>
                  <span className="text-[9px] text-emerald-500 font-semibold block">
                    Gross: ₹{(branchMetrics?.todayGrossRevenue ?? 0).toLocaleString('en-IN')} • {todayCheckIns} Punches
                  </span>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-1">
                  <span className="text-[9px] text-slate-400 uppercase font-bold">Live Occupancy</span>
                  <div className="text-lg font-black text-blue-400">
                    {branchMetrics?.occupancyRate ?? 0}%
                  </div>
                  <span className="text-[9px] text-slate-500 block">
                    {branchMetrics?.activeNow ?? 0} / {branchMetrics?.totalSeats ?? 0} occupied now
                  </span>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-1">
                  <span className="text-[9px] text-slate-400 uppercase font-bold">Total Desks</span>
                  <div className="text-lg font-black text-white">
                    {branchMetrics?.totalSeats ?? 0}
                  </div>
                  <span className="text-[9px] text-emerald-400 block">
                    {branchMetrics?.onlineSeats ?? 0} Online • {(branchMetrics?.totalSeats ?? 0) - (branchMetrics?.onlineSeats ?? 0)} Maint.
                  </span>
                </div>
              </div>

              {/* Pricing & Memberships Info */}
              <div className="p-3.5 bg-slate-900 border border-slate-800 rounded-2xl space-y-2">
                <span className="font-extrabold text-white text-xs block">Pricing Plans</span>
                <div className="grid grid-cols-3 gap-2 text-center text-[10px]">
                  <div className="p-2 bg-slate-950 rounded-xl border border-slate-800">
                    <span className="text-slate-400 block">Hourly</span>
                    <span className="font-bold text-blue-400">₹{library.hourlyRate}/h</span>
                  </div>
                  <div className="p-2 bg-slate-950 rounded-xl border border-slate-800">
                    <span className="text-slate-400 block">Monthly</span>
                    <span className="font-bold text-amber-400">
                      {library.enableMembership !== false && library.enableMonthly !== false
                        ? `₹${library.monthlyRate || 1200}/m`
                        : 'Disabled'}
                    </span>
                  </div>
                  <div className="p-2 bg-slate-950 rounded-xl border border-slate-800">
                    <span className="text-slate-400 block">Yearly VIP</span>
                    <span className="font-bold text-purple-400">
                      {library.enableMembership !== false && library.enableYearly !== false
                        ? `₹${library.yearlyRate || 12000}/y`
                        : 'Disabled'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Operating Hours & Address */}
              <div className="p-3.5 bg-slate-900 border border-slate-800 rounded-2xl space-y-2">
                <span className="font-extrabold text-white text-xs block">Operating Hours & Address</span>
                <div className="grid grid-cols-2 gap-2 text-slate-300">
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                    <span className="text-[9px] text-slate-500 uppercase block">Timings</span>
                    <span className="font-bold text-white">{library.openingTime} - {library.closingTime}</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                    <span className="text-[9px] text-slate-500 uppercase block">Active Desks</span>
                    <span className="font-bold text-emerald-400">
                      {library.seats?.filter((s: any) => s.isAvailable !== false).length || 0} Online
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400 pt-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-500 inline mr-1" />
                  {library.address}, {library.city}, {library.state}
                </p>
              </div>

              {/* Past Months Revenue & Archived Bookings Shortcuts */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setIsOldRecordsModalOpen(true)}
                  className="p-3 bg-slate-900 border border-slate-800 hover:border-emerald-500/40 rounded-2xl text-left space-y-1 transition active:scale-95 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <Archive className="w-4 h-4 text-emerald-400" />
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                  </div>
                  <span className="font-extrabold text-white text-xs block">Monthly Archive</span>
                  <span className="text-[9px] text-slate-400 block">
                    {dashboardMetrics?.oldRecords?.length || 0} past months
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    fetchOldBookings();
                    setIsOldBookingsModalOpen(true);
                  }}
                  className="p-3 bg-slate-900 border border-slate-800 hover:border-amber-500/40 rounded-2xl text-left space-y-1 transition active:scale-95 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <History className="w-4 h-4 text-amber-400" />
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                  </div>
                  <span className="font-extrabold text-white text-xs block">Old Bookings</span>
                  <span className="text-[9px] text-slate-400 block">Day-by-day archive</span>
                </button>
              </div>
            </div>
          )}

          {/* Sub-view 2: Interactive Visual Seat Map */}
          {branchSubView === 'seats' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-bold text-white text-xs block">Branch Visual Seat Map</span>
                  <span className="text-[10px] text-slate-400">Tap any desk to inspect or manage</span>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 bg-slate-900 border border-slate-800 rounded-lg text-emerald-400 font-bold">
                  {branchMetrics?.activeNow ?? 0} Occupied • {branchMetrics?.onlineSeats ?? 0}/{branchMetrics?.totalSeats ?? 0} Open
                </span>
              </div>

              {/* Color Legend Banner */}
              <div className="flex flex-wrap gap-1.5 p-2.5 bg-slate-900 border border-slate-800 rounded-2xl text-[9px] font-bold">
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-950/60 text-emerald-400 border border-emerald-800/60">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                  Available
                </span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-950/60 text-blue-400 border border-blue-800/60">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-400"></span>
                  Booked
                </span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-950/60 text-purple-400 border border-purple-800/60">
                  <span className="w-1.5 h-1.5 rounded-full bg-purple-400"></span>
                  Checked-In
                </span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-950/60 text-amber-400 border border-amber-800/60">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
                  5m Hold
                </span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-950/60 text-rose-400 border border-rose-800/60">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400"></span>
                  Maint.
                </span>
              </div>

              {seatCategories.map((categoryGroup: any) => (
                <div key={categoryGroup.id} className="p-3 bg-slate-900 rounded-2xl border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-xs flex items-center gap-1.5">
                      {categoryGroup.icon === 'crown_monthly' ? (
                        <Crown className="w-3.5 h-3.5 text-amber-400" />
                      ) : categoryGroup.icon === 'crown_yearly' ? (
                        <Crown className="w-3.5 h-3.5 text-purple-400" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 text-blue-400" />
                      )}
                      <span>{categoryGroup.name}</span>
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono px-2 py-0.5 bg-slate-950 rounded-lg border border-slate-800">
                      {categoryGroup.seats.length} Desks
                    </span>
                  </div>

                  <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                    {categoryGroup.seats.map((seat: any) => {
                      const isMaint = seat.status === 'MAINTENANCE' || seat.isAvailable === false;
                      const isCheckedIn = !isMaint && seat.status === 'CHECKED_IN';
                      const isBooked = !isMaint && !isCheckedIn && seat.status === 'BOOKED';
                      const isLocked = !isMaint && !isCheckedIn && !isBooked && seat.status === 'LOCKED';

                      let seatBg = 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300';
                      let statusText = 'OPEN';

                      if (isMaint) {
                        seatBg = 'bg-rose-950/40 border-rose-500/40 text-rose-300';
                        statusText = 'MAINT.';
                      } else if (isCheckedIn) {
                        seatBg = 'bg-purple-950/60 border-purple-500/60 text-purple-300 ring-1 ring-purple-500/40';
                        const name = seat.activeStudentName;
                        statusText = name ? `${name.split(' ')[0]} (IN)` : 'IN';
                      } else if (isBooked) {
                        seatBg = 'bg-blue-950/60 border-blue-500/60 text-blue-300';
                        const name = seat.activeStudentName;
                        statusText = name ? name.split(' ')[0] : 'BOOKED';
                      } else if (isLocked) {
                        seatBg = 'bg-amber-950/60 border-amber-500/60 text-amber-300';
                        statusText = 'HOLD';
                      }

                      return (
                        <button
                          key={seat.id}
                          type="button"
                          onClick={() => setSelectedSeatForAction({ ...seat, categoryTag: categoryGroup.tag })}
                          className={`p-2 rounded-xl border text-center transition active:scale-95 cursor-pointer relative ${seatBg}`}
                          title={`Desk ${seat.seatNumber} (${categoryGroup.tag})`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-bold text-xs">{seat.seatNumber}</span>
                            <span className="text-[8px] font-extrabold px-1 rounded bg-black/40 opacity-80">
                              {categoryGroup.tag === 'YEARLY VIP' ? 'VIP' : categoryGroup.tag === 'MONTHLY PASS' ? 'PASS' : 'HR'}
                            </span>
                          </div>
                          <div className="text-[8.5px] mt-1 font-bold truncate opacity-90 uppercase">
                            {statusText}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Sub-view 3: Student Directory */}
          {branchSubView === 'students' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-white text-xs block">
                  Student Directory • {library.lid || 'LID'}
                </span>
                <span className="text-[10px] text-purple-400 font-mono font-bold">
                  {usersList.length} Students
                </span>
              </div>

              {usersList.length === 0 ? (
                <div className="p-8 text-center bg-slate-900 rounded-3xl border border-slate-800 text-slate-400">
                  <Users className="w-8 h-8 mx-auto text-slate-600 mb-2" />
                  <p>No active students registered at this branch yet.</p>
                </div>
              ) : (
                usersList.map((st: any) => (
                  <div
                    key={st.id}
                    onClick={() => setSelectedStudent(st)}
                    className="p-3 bg-slate-900 border border-slate-800 hover:border-purple-500/40 rounded-2xl flex items-center justify-between cursor-pointer active:scale-[0.99] transition"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {st.avatar ? (
                        <img
                          src={st.avatar}
                          alt={st.name}
                          className="w-9 h-9 rounded-xl object-cover border border-purple-500/30 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-xl bg-blue-600/20 text-blue-400 flex items-center justify-center font-bold text-xs shrink-0">
                          {st.name ? st.name[0].toUpperCase() : 'S'}
                        </div>
                      )}
                      <div className="min-w-0">
                        <h4 className="font-bold text-white text-xs truncate">{st.name}</h4>
                        <span className="text-[10px] text-slate-400 font-mono truncate block">
                          {st.studentId || st.phone || st.email}
                        </span>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-slate-800 text-emerald-400 text-[10px] font-bold shrink-0">
                      {st.totalBookings || 1} Bookings
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );

  // Desk Live Inspector Modal
  const renderSeatInspectorModal = () =>
    selectedSeatForAction && (
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/85 backdrop-blur-md animate-fade-in text-xs">
        <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4">
          <div className="flex items-center justify-between pb-2.5 border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center text-blue-400">
                <Armchair className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-white">Desk {selectedSeatForAction.seatNumber}</h3>
                <span className="text-[10px] text-slate-400 uppercase font-bold">
                  {selectedSeatForAction.categoryTag || selectedSeatForAction.category} • ₹{selectedSeatForAction.hourlyPrice}/h
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedSeatForAction(null)}
              className="p-1.5 rounded-full bg-slate-800 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center justify-between p-3 bg-slate-950 rounded-2xl border border-slate-800">
            <span className="text-slate-400 font-bold">Live Status</span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                selectedSeatForAction.status === 'CHECKED_IN'
                  ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                  : selectedSeatForAction.status === 'BOOKED'
                  ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                  : selectedSeatForAction.status === 'LOCKED'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                  : selectedSeatForAction.status === 'MAINTENANCE' || selectedSeatForAction.isAvailable === false
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
              }`}
            >
              {selectedSeatForAction.status}
            </span>
          </div>

          {/* Amenities */}
          <div className="flex gap-2 text-[10px]">
            {selectedSeatForAction.hasPowerSocket && (
              <span className="px-2.5 py-1 rounded-xl bg-slate-950 border border-slate-800 text-slate-300 flex items-center gap-1">
                <Plug className="w-3 h-3 text-amber-400" /> Power Socket
              </span>
            )}
            {selectedSeatForAction.hasLamp && (
              <span className="px-2.5 py-1 rounded-xl bg-slate-950 border border-slate-800 text-slate-300 flex items-center gap-1">
                <Lamp className="w-3 h-3 text-blue-400" /> Study Lamp
              </span>
            )}
          </div>

          {/* Occupant / Active Booking Card */}
          {selectedSeatForAction.activeBookingCode && (
            <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 space-y-2">
              <span className="text-[9px] font-black uppercase text-slate-500 block">
                Assigned Student / Pass Details
              </span>
              <div className="flex items-center gap-2.5">
                {selectedSeatForAction.activeStudentAvatar ? (
                  <img
                    src={selectedSeatForAction.activeStudentAvatar}
                    alt=""
                    className="w-9 h-9 rounded-xl object-cover border border-blue-500/30 shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-xl bg-blue-600/20 text-blue-400 flex items-center justify-center font-bold text-xs shrink-0">
                    {selectedSeatForAction.activeStudentName?.charAt(0).toUpperCase() || 'S'}
                  </div>
                )}
                <div className="min-w-0">
                  <h4 className="font-bold text-white text-xs truncate">
                    {selectedSeatForAction.activeStudentName || 'Student'}
                  </h4>
                  <span className="text-[10px] font-mono text-indigo-400 block">
                    {selectedSeatForAction.activeBookingCode} • {selectedSeatForAction.activeBookingType}
                  </span>
                </div>
              </div>

              {(selectedSeatForAction.activeSlotTime || selectedSeatForAction.activeStudentPhone) && (
                <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-900">
                  <span>{selectedSeatForAction.activeSlotTime || 'Full Shift'}</span>
                  <span className="font-mono">{selectedSeatForAction.activeStudentPhone || ''}</span>
                </div>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="space-y-2 pt-1">
            {selectedSeatForAction.status === 'BOOKED' && selectedSeatForAction.activeBookingCode && (
              <button
                type="button"
                disabled={seatActionLoading}
                onClick={() => handleVerifyAndCheckIn(selectedSeatForAction.activeBookingCode)}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 transition active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                <UserCheck className="w-4 h-4" />
                <span>{seatActionLoading ? 'Processing...' : 'Punch Check-In Now'}</span>
              </button>
            )}

            {selectedSeatForAction.status === 'CHECKED_IN' &&
              (selectedSeatForAction.activeAttendanceId || selectedSeatForAction.activeBookingId) && (
                <button
                  type="button"
                  disabled={seatActionLoading}
                  onClick={() =>
                    handleManagerCheckOut(
                      selectedSeatForAction.activeAttendanceId || selectedSeatForAction.activeBookingId
                    )
                  }
                  className="w-full py-2.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 transition active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{seatActionLoading ? 'Processing...' : 'Check-Out Student'}</span>
                </button>
              )}

            <button
              type="button"
              disabled={seatActionLoading}
              onClick={() => handleToggleSeat(selectedSeatForAction.id)}
              className={`w-full py-2.5 rounded-xl font-bold transition active:scale-95 disabled:opacity-50 cursor-pointer ${
                selectedSeatForAction.isAvailable === false
                  ? 'bg-blue-600 hover:bg-blue-500 text-white'
                  : 'bg-rose-950/70 hover:bg-rose-900/70 border border-rose-500/40 text-rose-300'
              }`}
            >
              {selectedSeatForAction.isAvailable === false
                ? 'Set Desk Available (Online)'
                : 'Put Desk Under Maintenance'}
            </button>
          </div>
        </div>
      </div>
    );

  // Global PIN Verification Modal
  const renderPinModal = () =>
    isPinModalOpen && (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-md animate-fade-in">
        <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-2xl space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-emerald-400" />
              <h3 className="text-sm font-extrabold text-white">Unlock Branch Console</h3>
            </div>
            <button
              type="button"
              onClick={() => setIsPinModalOpen(false)}
              className="p-1 rounded-full text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleVerifyPin} className="space-y-4">
            <p className="text-[11px] text-slate-300 leading-tight">
              Enter your 6-digit Manager PIN assigned by the owner to access branch operations.
            </p>

            <input
              type="password"
              required
              maxLength={6}
              autoFocus
              placeholder="••••••"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
              className="w-full py-3 bg-slate-950 border border-slate-800 rounded-2xl text-center text-xl font-mono text-white tracking-widest focus:outline-none focus:border-emerald-500"
            />

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={verifyingPin || pinInput.length !== 6}
                className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl font-bold shadow-md shadow-emerald-950/40 active:scale-95 transition"
              >
                {verifyingPin ? 'Verifying...' : 'Unlock Console'}
              </button>
              <button
                type="button"
                onClick={() => setIsPinModalOpen(false)}
                className="px-4 py-3 bg-slate-800 text-slate-300 rounded-xl font-bold"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      </div>
    );

  // Global Old Records (Monthly Historical Archive) Modal
  const renderOldRecordsModal = () =>
    isOldRecordsModalOpen && (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-md animate-fade-in text-xs">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
                <History className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-white">Old Records & Past Months</h3>
                <span className="text-[10px] text-slate-400">Archived Monthly Net Revenue • {library.name}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsOldRecordsModalOpen(false)}
              className="p-1.5 rounded-full bg-slate-800 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800/80 text-[11px] text-slate-400 leading-relaxed">
            💡 <strong>Auto-Archive:</strong> Current month ({dashboardMetrics?.currentMonthName || 'This Month'}) complete hote hi uska net revenue aur bookings data yahan automatically archive ho jata hai.
          </div>

          <div className="space-y-2.5 overflow-y-auto flex-1 pr-1">
            {!dashboardMetrics?.oldRecords || dashboardMetrics.oldRecords.length === 0 ? (
              <div className="p-8 text-center bg-slate-950 rounded-2xl border border-slate-800 space-y-2">
                <Archive className="w-8 h-8 text-slate-600 mx-auto" />
                <p className="text-white font-bold text-xs">No Past Months Archived Yet</p>
                <p className="text-[10px] text-slate-400">
                  Jab yeh maheena ({dashboardMetrics?.currentMonthName || 'Current Month'}) pura hoga, tab uska revenue yahan auto-archive ho jayega.
                </p>
              </div>
            ) : (
              dashboardMetrics.oldRecords.map((rec: any) => (
                <div
                  key={rec.monthKey}
                  className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800/80 flex items-center justify-between hover:border-emerald-500/40 transition"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="font-extrabold text-white text-xs">{rec.label}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 block">
                      {rec.bookingsCount} Completed Bookings
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="font-mono font-black text-sm text-emerald-400 block">
                      ₹{rec.totalRevenue.toLocaleString('en-IN')}
                    </span>
                    <span className="text-[9px] text-slate-500 block">
                      Gross ₹{(rec.grossRevenue ?? rec.totalRevenue).toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setIsOldRecordsModalOpen(false)}
              className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold cursor-pointer transition active:scale-95"
            >
              Close Archive
            </button>
          </div>
        </div>
      </div>
    );

  // =========================================================================
  // TAB 2: MANAGER BOOKINGS (Date-Wise Folders + Today / All / Active Passes)
  // =========================================================================
  const renderBookingsTab = () => (
    <div className="space-y-3.5 pb-28 px-4 pt-3 text-xs">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-1.5 text-blue-400 font-bold uppercase tracking-wider text-[10px]">
            <CalendarCheck className="w-3.5 h-3.5 text-blue-400" />
            <span>Branch Reservations</span>
          </div>
          <h2 className="text-xl font-black text-white tracking-tight">Bookings Register</h2>
          <span className="text-[10px] text-slate-400">{library.name} • {allBookingsList.length} total</span>
        </div>

        <button
          type="button"
          onClick={() => {
            fetchOldBookings();
            setIsOldBookingsModalOpen(true);
          }}
          className="px-2.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 font-bold text-[10px] flex items-center gap-1 active:scale-95 transition cursor-pointer"
        >
          <History className="w-3 h-3" />
          <span>Archive</span>
        </button>
      </div>

      {renderLiveSyncBar()}

      {/* Scope Tabs (All Dates | Today | Active Passes) */}
      <div className="grid grid-cols-3 gap-1 p-1 bg-slate-900 rounded-2xl border border-slate-800 text-center font-bold text-[11px]">
        <button
          type="button"
          onClick={() => setBookingScope('all')}
          className={`py-1.5 rounded-xl transition cursor-pointer ${
            bookingScope === 'all' ? 'bg-blue-600 text-white shadow' : 'text-slate-400'
          }`}
        >
          All Dates
        </button>
        <button
          type="button"
          onClick={() => setBookingScope('today')}
          className={`py-1.5 rounded-xl transition cursor-pointer ${
            bookingScope === 'today' ? 'bg-blue-600 text-white shadow' : 'text-slate-400'
          }`}
        >
          Today & Active
        </button>
        <button
          type="button"
          onClick={() => setBookingScope('passes')}
          className={`py-1.5 rounded-xl transition cursor-pointer ${
            bookingScope === 'passes' ? 'bg-blue-600 text-white shadow' : 'text-slate-400'
          }`}
        >
          Monthly / VIP
        </button>
      </div>

      {/* Search & Filter */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={bookingSearch}
            onChange={(e) => setBookingSearch(e.target.value)}
            placeholder="Search student, desk, pass code..."
            className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-8 pr-3 py-2 text-white placeholder-slate-500 text-xs focus:outline-none focus:border-blue-500"
          />
        </div>
        <select
          value={bookingFilterType}
          onChange={(e) => setBookingFilterType(e.target.value)}
          className="bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-white text-xs font-bold focus:outline-none focus:border-blue-500 cursor-pointer"
        >
          <option value="ALL">All Plans</option>
          <option value="HOURLY">Hourly</option>
          <option value="MONTHLY">Monthly</option>
          <option value="YEARLY">Yearly VIP</option>
        </select>
      </div>

      {/* Date-Wise Folders */}
      <div className="space-y-2.5">
        {groupedBookings.length === 0 ? (
          <div className="p-8 text-center bg-slate-900 rounded-3xl border border-slate-800 space-y-2">
            <Calendar className="w-8 h-8 text-slate-600 mx-auto" />
            <p className="text-white font-bold">No Bookings Found</p>
            <p className="text-[11px] text-slate-400">
              {bookingScope === 'today'
                ? 'No reservations for today yet. Tap "All Dates" to view past and active records.'
                : 'No bookings match your current search or filter.'}
            </p>
            {bookingScope === 'today' && (
              <button
                type="button"
                onClick={() => setBookingScope('all')}
                className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs transition cursor-pointer"
              >
                <span>View All Dates</span>
              </button>
            )}
          </div>
        ) : (
          groupedBookings.map((group) => {
            const isExpanded = expandedBookingDates.includes(group.date);
            return (
              <div
                key={group.date}
                className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-md transition"
              >
                <button
                  type="button"
                  onClick={() =>
                    setExpandedBookingDates((prev) =>
                      prev.includes(group.date)
                        ? prev.filter((d) => d !== group.date)
                        : [...prev, group.date]
                    )
                  }
                  className="w-full p-3.5 flex items-center justify-between text-left hover:bg-slate-800/50 transition cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`p-2 rounded-xl border ${
                        group.isToday
                          ? 'bg-blue-500/10 text-blue-400 border-blue-500/30'
                          : 'bg-slate-800 text-slate-300 border-slate-700'
                      }`}
                    >
                      <Calendar className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-black text-white text-xs">{group.formattedDate}</span>
                        {group.isToday && (
                          <span className="px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30 font-black text-[9px] uppercase">
                            Today
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400">
                        {group.count} booking{group.count === 1 ? '' : 's'} • Net ₹{group.totalRev}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-1 rounded-xl bg-slate-950 text-white font-mono font-bold text-[10px] border border-slate-800">
                      {group.count}
                    </span>
                    {isExpanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                  </div>
                </button>

                {isExpanded && (
                  <div className="p-3 pt-0 space-y-2.5 border-t border-slate-800/80 mt-1">
                    {group.items.map((b) => (
                      <div key={b.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2 shadow-sm">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 min-w-0">
                            {b.user?.avatar ? (
                              <img
                                src={b.user.avatar}
                                alt={b.user.name}
                                className="w-8 h-8 rounded-xl object-cover border border-blue-500/30 shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-xl bg-blue-600/20 text-blue-400 font-bold flex items-center justify-center text-xs shrink-0">
                                {b.user?.name ? b.user.name[0].toUpperCase() : 'S'}
                              </div>
                            )}
                            <div className="min-w-0">
                              <h4 className="font-extrabold text-white text-xs truncate">{b.user?.name || 'Student'}</h4>
                              <span className="font-mono text-[10px] text-indigo-400 font-bold">{b.bookingCode}</span>
                            </div>
                          </div>

                          <span className="px-2.5 py-0.5 rounded-full bg-blue-600/20 border border-blue-500/40 text-blue-300 font-black text-[10px] shrink-0">
                            Desk {b.seat?.seatNumber || 'N/A'}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 p-2 bg-slate-900 rounded-xl border border-slate-800/80 text-[10px] text-slate-300">
                          <div>
                            <span className="text-slate-500 block text-[9px] uppercase">Plan</span>
                            <span className="font-bold text-white">{b.bookingType || 'HOURLY'}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block text-[9px] uppercase">Slot</span>
                            <span className="font-medium text-slate-300">
                              {b.startTime && b.endTime ? `${b.startTime}-${b.endTime}` : b.date || 'Today'}
                            </span>
                          </div>
                          <div className="text-right">
                            <span className="text-slate-500 block text-[9px] uppercase">Status</span>
                            <span
                              className={`font-black ${
                                b.status === 'CHECKED_IN'
                                  ? 'text-emerald-400'
                                  : b.status === 'CONFIRMED' || b.status === 'ACTIVE'
                                  ? 'text-blue-400'
                                  : b.status === 'COMPLETED'
                                  ? 'text-slate-300'
                                  : 'text-rose-400'
                              }`}
                            >
                              {b.status}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[10px] pt-0.5">
                          <span className="text-slate-400">{b.user?.phone || 'No phone'}</span>
                          <span className="font-bold text-emerald-400">
                            ₹{b.totalAmount || b.payment?.amount || 0} • {b.payment?.paymentStatus || 'PAID'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  // =========================================================================
  // TAB 3: MANAGER ATTENDANCE (Gate Scanner & Date-Wise Live Register)
  // =========================================================================
  const renderAttendanceTab = () => (
    <div className="space-y-4 pb-28 px-4 pt-3 text-xs">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-1.5 text-emerald-400 font-bold uppercase tracking-wider text-[10px]">
            <QrCode className="w-3.5 h-3.5 text-emerald-400" />
            <span>Gate Security</span>
          </div>
          <h2 className="text-xl font-black text-white tracking-tight">Attendance Register</h2>
          <span className="text-[10px] text-slate-400">
            {library.name} • {todayCheckIns} Punches Today
          </span>
        </div>

        <button
          type="button"
          onClick={() => setIsScannerOpen(true)}
          className="px-3.5 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl shadow-lg shadow-emerald-950/40 font-bold flex items-center gap-1.5 active:scale-95 transition cursor-pointer"
        >
          <Camera className="w-4 h-4" />
          <span>Scan Camera</span>
        </button>
      </div>

      {renderLiveSyncBar()}

      {/* Manual Pass Code Quick Verification Bar */}
      <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 space-y-2 shadow-md">
        <label className="text-[10px] font-bold text-slate-400 uppercase block">
          Instant Pass Check-In (Code or Camera)
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value.toUpperCase())}
            placeholder="Enter Booking Pass Code..."
            className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-emerald-500 uppercase"
          />
          <button
            type="button"
            onClick={() => handleVerifyAndCheckIn(manualCode)}
            disabled={verifyingCode}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl text-xs flex items-center gap-1 shadow transition active:scale-95 cursor-pointer whitespace-nowrap"
          >
            {verifyingCode ? 'Recording...' : 'Punch Entry'}
          </button>
        </div>
      </div>

      {/* Search Attendance Logs */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
        <input
          type="text"
          value={attendanceSearch}
          onChange={(e) => setAttendanceSearch(e.target.value)}
          placeholder="Search attendance by student, desk, pass code..."
          className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-8 pr-3 py-2 text-white placeholder-slate-500 text-xs focus:outline-none focus:border-emerald-500"
        />
      </div>

      {/* Gate Attendance Register (Date-Wise Folders) */}
      <div className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between">
          <span className="font-extrabold text-white text-xs">Gate Attendance Logs</span>
          <span className="text-[10px] text-emerald-400 font-mono font-bold">
            {filteredAttendance.length} Records
          </span>
        </div>

        {groupedAttendance.length === 0 ? (
          <div className="p-6 text-center bg-slate-900 rounded-2xl border border-slate-800 space-y-1">
            <Calendar className="w-7 h-7 text-slate-600 mx-auto" />
            <p className="text-white font-bold text-xs">No Punches Recorded Yet</p>
            <p className="text-[10px] text-slate-400">
              Punches will appear here in real-time when students scan passes or check out.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {groupedAttendance.map((group) => {
              const isExpanded = expandedAttendanceDates.includes(group.date);
              return (
                <div
                  key={group.date}
                  className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-md"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedAttendanceDates((prev) =>
                        prev.includes(group.date)
                          ? prev.filter((d) => d !== group.date)
                          : [...prev, group.date]
                      )
                    }
                    className="w-full p-3.5 flex items-center justify-between text-left hover:bg-slate-800/50 transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`p-2 rounded-xl border ${
                          group.isToday
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                            : 'bg-slate-800 text-slate-300 border-slate-700'
                        }`}
                      >
                        <Calendar className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-black text-white text-xs">{group.formattedDate}</span>
                          {group.isToday && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-black text-[9px] uppercase">
                              Today
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-400">
                          {group.count} student punch{group.count === 1 ? '' : 'es'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-1 rounded-xl bg-slate-950 text-emerald-400 font-mono font-bold text-[10px] border border-slate-800">
                        {group.count}
                      </span>
                      {isExpanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="p-3 pt-0 space-y-2 border-t border-slate-800/80 mt-1">
                      {group.items.map((log: any) => (
                        <div
                          key={log.id}
                          className="p-3 bg-slate-950 rounded-xl border border-slate-800 space-y-2 shadow-sm"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {log.user?.avatar ? (
                                <img
                                  src={log.user.avatar}
                                  alt={log.user.name}
                                  className="w-8 h-8 rounded-xl object-cover border border-emerald-500/30 shrink-0"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-400 font-bold flex items-center justify-center text-xs shrink-0">
                                  {log.user?.name ? log.user.name[0].toUpperCase() : 'S'}
                                </div>
                              )}
                              <div className="min-w-0">
                                <h4 className="font-bold text-white text-xs truncate">
                                  {log.user?.name || 'Student'}
                                </h4>
                                <p className="text-[10px] text-slate-400 truncate">
                                  Desk {log.seatNumber || log.booking?.seat?.seatNumber || 'Assigned'} • {log.booking?.bookingType || log.passType || 'Pass'}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {log.checkOutType === 'MANUAL' && (
                                <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[9px] font-bold">
                                  Manual Exit
                                </span>
                              )}
                              {log.checkOutType === 'MANAGER_MANUAL' && (
                                <span className="px-1.5 py-0.5 rounded-md bg-blue-500/20 text-blue-300 border border-blue-500/30 text-[9px] font-bold">
                                  Mgr Exit
                                </span>
                              )}
                              {log.checkOutType === 'AUTO_EXPIRED' && (
                                <span className="px-1.5 py-0.5 rounded-md bg-purple-500/20 text-purple-300 border border-purple-500/30 text-[9px] font-bold">
                                  Auto Exit
                                </span>
                              )}
                              {!log.checkOutTime ? (
                                <span className="px-2 py-0.5 rounded-lg bg-emerald-950 text-emerald-300 border border-emerald-800 text-[9px] font-bold flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                                  Inside
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-slate-300 border border-slate-800 text-[9px] font-bold">
                                  Exited
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="p-2 bg-slate-900 rounded-xl border border-slate-800/80 grid grid-cols-3 gap-2 text-[10px]">
                            <div>
                              <span className="text-[9px] text-slate-500 block uppercase font-bold">Date</span>
                              <span className="text-white font-mono">{log.date}</span>
                            </div>
                            <div>
                              <span className="text-[9px] text-slate-500 block uppercase font-bold">Check-In</span>
                              <span className="text-emerald-400 font-mono font-bold">
                                {new Date(log.checkInTime).toLocaleTimeString('en-US', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                            <div>
                              <span className="text-[9px] text-slate-500 block uppercase font-bold">Check-Out</span>
                              <span className={`font-mono font-bold ${log.checkOutTime ? 'text-amber-400' : 'text-slate-500'}`}>
                                {log.checkOutTime
                                  ? new Date(log.checkOutTime).toLocaleTimeString('en-US', {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })
                                  : 'In Hall'}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            {log.durationMinutes !== null && log.durationMinutes !== undefined && log.durationMinutes > 0 ? (
                              <span className="text-[10px] text-slate-400">
                                Total Time: <strong className="text-white">{Math.floor(log.durationMinutes / 60)}h {log.durationMinutes % 60}m</strong>
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-500 font-mono">
                                {log.booking?.bookingCode || ''}
                              </span>
                            )}

                            {!log.checkOutTime && (
                              <button
                                type="button"
                                disabled={checkingOutAttId === log.id}
                                onClick={() => handleManagerCheckOut(log.id)}
                                className="px-2.5 py-1 bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-amber-300 rounded-lg text-[10px] font-bold flex items-center gap-1 transition active:scale-95 disabled:opacity-50 cursor-pointer"
                              >
                                <LogOut className="w-3 h-3" />
                                <span>{checkingOutAttId === log.id ? 'Exiting...' : 'Check Out'}</span>
                              </button>
                            )}
                          </div>

                          {log.manualExitNotes && (
                            <div className="text-[10px] text-slate-400 italic bg-slate-900/70 px-2 py-1 rounded-lg border border-slate-800/60">
                              📝 {log.manualExitNotes}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Scanner Modal */}
      <MobileScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        selectedLibraryId={library.id}
        onCheckInSuccess={() => fetchManagerData(true)}
      />
    </div>
  );

  // =========================================================================
  // TAB 4: USERS (Students who have booked this library)
  // =========================================================================
  const renderUsersTab = () => (
    <div className="space-y-3.5 pb-28 px-4 pt-3 text-xs">
      <div>
        <div className="flex items-center gap-1.5 text-purple-400 font-bold uppercase tracking-wider text-[10px]">
          <Users className="w-3.5 h-3.5 text-purple-400" />
          <span>Branch Community</span>
        </div>
        <h2 className="text-xl font-black text-white tracking-tight">Registered Students</h2>
        <span className="text-[10px] text-slate-400">
          Students who booked seats in {library.name}
        </span>
      </div>

      {renderLiveSyncBar()}

      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
        <input
          type="text"
          value={userSearch}
          onChange={(e) => setUserSearch(e.target.value)}
          placeholder="Search students by name, ID, phone..."
          className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-8 pr-3 py-2 text-white placeholder-slate-500 text-xs focus:outline-none focus:border-purple-500"
        />
      </div>

      <div className="space-y-2.5">
        {filteredUsers.length === 0 ? (
          <div className="p-8 text-center bg-slate-900 rounded-3xl border border-slate-800 space-y-2">
            <Users className="w-8 h-8 text-slate-600 mx-auto" />
            <p className="text-white font-bold">No Students Yet</p>
            <p className="text-[11px] text-slate-400">
              Students who make reservations in this library will automatically appear in this directory.
            </p>
          </div>
        ) : (
          filteredUsers.map((stu) => (
            <div
              key={stu.id}
              onClick={() => setSelectedStudent(stu)}
              className="p-3.5 bg-slate-900 border border-slate-800 rounded-2xl flex items-center justify-between gap-3 shadow-md hover:border-purple-500/40 transition cursor-pointer active:scale-98"
            >
              <div className="flex items-center gap-3 min-w-0">
                {stu.avatar ? (
                  <img
                    src={stu.avatar}
                    alt={stu.name}
                    className="w-10 h-10 rounded-xl object-cover shrink-0 border border-purple-500/30 shadow-sm"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-600 to-indigo-600 text-white font-black text-sm flex items-center justify-center shrink-0">
                    {stu.name ? stu.name[0].toUpperCase() : 'S'}
                  </div>
                )}
                <div className="min-w-0">
                  <h4 className="font-extrabold text-white text-xs truncate">{stu.name}</h4>
                  <span className="text-[10px] font-mono text-purple-400 block truncate">
                    {stu.studentId || 'LIB-STU-AUTO'}
                  </span>
                  <span className="text-[10px] text-slate-400 block">{stu.phone || 'No phone'}</span>
                </div>
              </div>

              <div className="text-right shrink-0">
                <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 font-bold text-[10px] block">
                  {stu.totalBookings} Bookings
                </span>
                <span className="text-[9px] text-slate-500 mt-0.5 block">Tap to view</span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );

  // Global Student Details Modal (accessible from both Overview Students & Users tab)
  const renderStudentModal = () =>
    selectedStudent && (
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/90 backdrop-blur-md animate-fade-in text-xs">
        <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-800">
            <span className="text-xs font-bold text-slate-400 uppercase">Student Profile</span>
            <button
              type="button"
              onClick={() => setSelectedStudent(null)}
              className="p-1 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-3">
            {selectedStudent.avatar ? (
              <img
                src={selectedStudent.avatar}
                alt={selectedStudent.name}
                className="w-12 h-12 rounded-2xl object-cover shadow-md border border-purple-500/40 shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-purple-600 to-indigo-600 text-white font-black text-base flex items-center justify-center shadow-md shrink-0">
                {selectedStudent.name ? selectedStudent.name[0].toUpperCase() : 'S'}
              </div>
            )}
            <div>
              <h3 className="text-sm font-extrabold text-white">{selectedStudent.name}</h3>
              <span className="font-mono text-xs text-purple-400 font-bold block">
                {selectedStudent.studentId || 'LIB-STU-AUTO'}
              </span>
            </div>
          </div>

          <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 space-y-2 text-[11px] text-slate-300">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Email:</span>
              <span className="font-semibold text-white truncate max-w-[180px]">{selectedStudent.email}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Phone:</span>
              <span className="font-semibold text-white font-mono">{selectedStudent.phone || 'N/A'}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Location:</span>
              <span className="font-semibold text-white">
                {selectedStudent.city && selectedStudent.state
                  ? `${selectedStudent.city}, ${selectedStudent.state}`
                  : 'Not specified'}
              </span>
            </div>
            <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
              <span className="text-slate-500">Branch Bookings:</span>
              <span className="font-bold text-emerald-400">{selectedStudent.totalBookings} Total Reservations</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSelectedStudent(null)}
            className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold transition active:scale-95"
          >
            Close
          </button>
        </div>
      </div>
    );

  // =========================================================================
  // TAB 5: MANAGER PROFILE
  // =========================================================================
  const renderProfileTab = () => {
    const avatarSrc = user?.avatar || managerInfo?.avatar;
    return (
      <div className="space-y-4 pb-28 px-4 pt-3 text-xs">
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4 relative overflow-hidden">
          <div className="flex items-center gap-3.5">
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt={user?.name}
                className="w-16 h-16 rounded-2xl object-cover shadow-md border-2 border-emerald-500/40 shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-600 text-white flex items-center justify-center font-black text-2xl shadow-md border-2 border-slate-800 shrink-0">
                <span>{user?.name?.charAt(0).toUpperCase() || 'M'}</span>
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <h2 className="text-base font-extrabold text-white truncate">{user?.name}</h2>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-emerald-950 text-emerald-300 border border-emerald-800">
                  Staff Manager
                </span>
              </div>
              <p className="text-slate-400 text-xs truncate mt-0.5">{user?.email}</p>
              <p className="text-[10px] text-emerald-400 font-bold mt-0.5">
                Assigned to: {library.name}
              </p>
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800/80 flex items-center gap-2 text-[10px] text-slate-300">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>
              <strong>Single-Device Security:</strong> Manager authenticated on this device.
            </span>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 shadow-xl space-y-2.5">
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 border-b border-slate-800 pb-2">
            Manager Staff Credentials
          </h3>
          <div className="space-y-2 text-slate-300">
            <div className="flex items-center justify-between py-1 border-b border-slate-800/60">
              <span className="text-slate-500">Manager Name</span>
              <span className="font-semibold text-white">{user?.name}</span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-slate-800/60">
              <span className="text-slate-500">Manager ID / Email</span>
              <span className="font-semibold text-white font-mono">{user?.email}</span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-slate-800/60">
              <span className="text-slate-500">Mobile Phone</span>
              <span className="font-semibold text-white">{user?.phone || managerInfo?.phone || 'Not added'}</span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-slate-500">Assigned Branch</span>
              <span className="font-bold text-emerald-400">{library.name} ({library.city})</span>
            </div>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-xl divide-y divide-slate-800/80">
          <button
            type="button"
            onClick={() => {
              fetchOldBookings();
              setIsOldBookingsModalOpen(true);
            }}
            className="w-full p-3.5 flex items-center justify-between text-left hover:bg-slate-800/50 transition cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
                <History className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-white block">Old Bookings History</span>
                <span className="text-[10px] text-slate-400">Day-by-day past reservations & collection records</span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-500" />
          </button>

          <button
            type="button"
            onClick={() => {
              setConsoleUnlocked(false);
              setIsPinModalOpen(true);
            }}
            className="w-full p-3.5 flex items-center justify-between text-left hover:bg-slate-800/50 transition cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                <KeyRound className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-white block">Unlock Branch with PIN</span>
                <span className="text-[10px] text-slate-400">Enter PIN to access seating controls</span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-600" />
          </button>

          <button
            type="button"
            onClick={() => {
              setConsoleUnlocked(false);
              logout();
              onLogout?.();
              toast.success('Manager session signed out successfully.');
            }}
            className="w-full p-3.5 flex items-center justify-between text-left hover:bg-rose-950/20 transition cursor-pointer active:scale-95"
          >
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-rose-500/10 text-rose-400 border border-rose-500/20">
                <LogOut className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-rose-300 block">Log Out</span>
                <span className="text-[10px] text-slate-500">Sign out and return to Info Gateway</span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-600" />
          </button>
        </div>
      </div>
    );
  };

  // Global Old Bookings Day-by-Day Historical Archive Modal
  const renderOldBookingsModal = () =>
    isOldBookingsModalOpen && (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-md animate-fade-in text-xs">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
                <History className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-white">Old Bookings History</h3>
                <span className="text-[10px] text-slate-400">Day-by-Day Past Records • {library.name}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsOldBookingsModalOpen(false)}
              className="p-1.5 rounded-full bg-slate-800 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800/80 text-[11px] text-slate-400 leading-relaxed">
            💡 <strong>Auto-Archive:</strong> Har din complete hote hi us din ki saari bookings date ke sath database me automatically archive ho jati hain.
          </div>

          <div className="space-y-2.5 overflow-y-auto flex-1 pr-1">
            {loadingOldBookings ? (
              <div className="p-8 text-center space-y-2">
                <Loader2 className="w-6 h-6 text-amber-400 animate-spin mx-auto" />
                <p className="text-slate-400 text-xs">Loading archived days from database...</p>
              </div>
            ) : oldBookingsDays.length === 0 ? (
              <div className="p-8 text-center bg-slate-950 rounded-2xl border border-slate-800 space-y-2">
                <Archive className="w-8 h-8 text-slate-600 mx-auto" />
                <p className="text-white font-bold text-xs">No Past Days Archived Yet</p>
                <p className="text-[10px] text-slate-400">
                  Jaise hi aaj ka din over hoga, us din ki saari bookings date ke sath yahan auto-archive ho jayengi.
                </p>
              </div>
            ) : (
              oldBookingsDays.map((day: any) => {
                const isExpanded = expandedDate === day.date;
                return (
                  <div
                    key={day.date}
                    className="rounded-2xl bg-slate-950 border border-slate-800/80 overflow-hidden transition"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedDate(isExpanded ? null : day.date)}
                      className="w-full p-3.5 flex items-center justify-between text-left hover:bg-slate-900/60 transition cursor-pointer"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-amber-400" />
                          <span className="font-extrabold text-white text-xs">{day.formattedDate || day.date}</span>
                        </div>
                        <span className="text-[10px] text-slate-400 block">
                          {day.totalBookings} {day.totalBookings === 1 ? 'Booking' : 'Bookings'}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="font-mono font-black text-sm text-emerald-400">
                          ₹{(day.totalRevenue || 0).toLocaleString('en-IN')}
                        </span>
                        {isExpanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="p-3 border-t border-slate-900 bg-slate-900/40 space-y-2">
                        {!day.bookings || day.bookings.length === 0 ? (
                          <p className="text-[10px] text-slate-500 italic">No bookings recorded for this day.</p>
                        ) : (
                          day.bookings.map((b: any) => (
                            <div
                              key={b.id}
                              className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5"
                            >
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-white text-xs">{b.user?.name || 'Student'}</span>
                                  <span className="font-mono text-[9px] text-slate-400">({b.bookingCode})</span>
                                </div>
                                <span className="px-2 py-0.5 rounded-full bg-blue-600/20 text-blue-300 font-bold text-[9px]">
                                  Desk {b.seat?.seatNumber || 'N/A'}
                                </span>
                              </div>

                              <div className="flex items-center justify-between text-[10px] text-slate-400">
                                <span>
                                  {b.bookingType || 'Hourly'} Pass • {b.startTime && b.endTime ? `${b.startTime}-${b.endTime}` : b.date}
                                </span>
                                <span className="font-bold text-emerald-400">
                                  ₹{b.totalAmount || 0} ({b.payment?.paymentStatus || 'PAID'})
                                </span>
                              </div>

                              {b.user?.phone && (
                                <div className="text-[9px] text-slate-500">📞 {b.user.phone}</div>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setIsOldBookingsModalOpen(false)}
              className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold cursor-pointer transition active:scale-95"
            >
              Close Old Bookings
            </button>
          </div>
        </div>
      </div>
    );

  return (
    <>
      {activeTab === 'manager_dashboard' && renderDashboardTab()}
      {activeTab === 'manager_bookings' && renderBookingsTab()}
      {activeTab === 'manager_attendance' && renderAttendanceTab()}
      {activeTab === 'manager_users' && renderUsersTab()}
      {activeTab === 'manager_profile' && renderProfileTab()}

      {/* Global Shared Modals */}
      {renderSeatInspectorModal()}
      {renderStudentModal()}
      {renderPinModal()}
      {renderOldRecordsModal()}
      {renderOldBookingsModal()}
    </>
  );
};

export default MobileManagerScreen;
