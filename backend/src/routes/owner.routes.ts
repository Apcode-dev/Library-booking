import { Router } from 'express';
import { OwnerController } from '../controllers/owner.controller';
import { authenticateUser, authorizeRoles } from '../middlewares/auth.middleware';

const router = Router();

// All routes require authentication
router.use(authenticateUser);

// Library creation & management (Owner / Admin only)
router.post('/libraries', authorizeRoles('OWNER', 'ADMIN'), OwnerController.createLibrary);
router.put('/libraries/:id', authorizeRoles('OWNER', 'ADMIN'), OwnerController.updateLibrary);

// Shared branch operations (Owner / Admin / Assigned Branch Manager — strictly scoped in controller)
router.get('/my-libraries', authorizeRoles('OWNER', 'ADMIN', 'MANAGER'), OwnerController.getMyLibraries);
router.get('/dashboard', authorizeRoles('OWNER', 'ADMIN', 'MANAGER'), OwnerController.getRevenueDashboard);
router.get(
  '/students-and-attendance',
  authorizeRoles('OWNER', 'ADMIN', 'MANAGER'),
  OwnerController.getStudentsAndAttendance
);
router.patch('/seats/:seatId/toggle', authorizeRoles('OWNER', 'ADMIN', 'MANAGER'), OwnerController.toggleSeatAvailability);
router.post('/verify-qr', authorizeRoles('OWNER', 'ADMIN', 'MANAGER'), OwnerController.verifyQrCode);
router.post('/check-in', authorizeRoles('OWNER', 'ADMIN', 'MANAGER'), OwnerController.checkInBooking);

// Seat creation (Owner / Admin only)
router.post('/libraries/:libraryId/seats', authorizeRoles('OWNER', 'ADMIN'), OwnerController.addSeat);

// 6-Digit Security PIN & Library Lock Management (Owner / Admin only)
router.get('/pin-status', authorizeRoles('OWNER', 'ADMIN'), OwnerController.getPinStatus);
router.post('/security-pin/setup', authorizeRoles('OWNER', 'ADMIN'), OwnerController.setupSecurityPin);
router.post('/security-pin/verify', authorizeRoles('OWNER', 'ADMIN'), OwnerController.verifySecurityPin);
router.post('/security-pin/forgot', authorizeRoles('OWNER', 'ADMIN'), OwnerController.forgotSecurityPin);
router.post('/security-pin/reset', authorizeRoles('OWNER', 'ADMIN'), OwnerController.resetSecurityPin);

// Library Managers Management (Owner / Admin only)
router.get('/managers', authorizeRoles('OWNER', 'ADMIN'), OwnerController.getManagers);
router.post('/managers', authorizeRoles('OWNER', 'ADMIN'), OwnerController.createManager);
router.delete('/managers/:id', authorizeRoles('OWNER', 'ADMIN'), OwnerController.deleteManager);

export default router;
