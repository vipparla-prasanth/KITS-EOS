import { useEffect, useLayoutEffect, useRef, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigationType, useParams } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { CoordinatorProtectedRoute } from './components/CoordinatorProtectedRoute';
import { PaymentManagerProtectedRoute } from './components/PaymentManagerProtectedRoute';
import { safeLazy } from './utils/safeLazy';
import {
  initScrollRestoration,
  applyNavigationScrollPolicy,
  saveScrollPosition,
} from '@kits-eos/shared/src/utils/scrollRestoration';

// Eagerly loaded critical landing page
import { Login } from './pages/Login';
import { AuthCallback } from './pages/AuthCallback';

// Layout & Route-level code-split pages wrapped with resilient safeLazy
const AdminLayout = safeLazy(() => import('./components/layout/AdminLayout'), 'AdminLayout');
const Dashboard = safeLazy(() => import('./pages/Dashboard'), 'Dashboard');
const AdminAccount = safeLazy(() => import('./pages/Account'), 'AdminAccount');
const AccessDenied = safeLazy(() => import('./pages/AccessDenied'), 'AccessDenied');
const NotFound = safeLazy(() => import('./pages/NotFound'), 'NotFound');
const EventsList = safeLazy(() => import('./pages/Events'), 'EventsList');
const CreateEvent = safeLazy(() => import('./pages/Events/Create'), 'CreateEvent');
const EventDetails = safeLazy(() => import('./pages/Events/Details'), 'EventDetails');
const EditEvent = safeLazy(() => import('./pages/Events/Edit'), 'EditEvent');
const CreateCategory = safeLazy(() => import('./pages/Categories/Create'), 'CreateCategory');
const CategoryDetails = safeLazy(() => import('./pages/Categories/Details'), 'CategoryDetails');
const EditCategory = safeLazy(() => import('./pages/Categories/Edit'), 'EditCategory');
const CreateSubEvent = safeLazy(() => import('./pages/SubEvents/Create'), 'CreateSubEvent');
const SubEventDetails = safeLazy(() => import('./pages/SubEvents/Details'), 'SubEventDetails');
const EditSubEvent = safeLazy(() => import('./pages/SubEvents/Edit'), 'EditSubEvent');
const CoordinatorsList = safeLazy(() => import('./pages/Coordinators'), 'CoordinatorsList');
const RegistrationsList = safeLazy(() => import('./pages/Registrations'), 'RegistrationsList');
const PaymentsList = safeLazy(() => import('./pages/Payments'), 'PaymentsList');
const AttendanceList = safeLazy(() => import('./pages/Attendance'), 'AttendanceList');
const ResultsList = safeLazy(() => import('./pages/Results'), 'ResultsList');
const FeedbackList = safeLazy(() => import('./pages/Feedback'), 'FeedbackList');
const ComplaintsList = safeLazy(() => import('./pages/Complaints'), 'ComplaintsList');
const StudentsList = safeLazy(() => import('./pages/Students'), 'StudentsList');
const SuspensionRequestsList = safeLazy(() => import('./pages/SuspensionRequests'), 'SuspensionRequestsList');
const NotificationsList = safeLazy(() => import('./pages/Notifications'), 'NotificationsList');
const CoordinatorPortal = safeLazy(() => import('./pages/Coordinator'), 'CoordinatorPortal');
const CoordinatorAssignmentSelect = safeLazy(() => import('./pages/Coordinator/CoordinatorAssignmentSelect'), 'CoordinatorAssignmentSelect');
const CoordinatorAssessmentDashboard = safeLazy(() => import('./pages/Coordinator/CoordinatorAssessmentDashboard'), 'CoordinatorAssessmentDashboard');
const Analytics = safeLazy(() => import('./pages/Analytics'), 'Analytics');
const PrivacyManagement = safeLazy(() => import('./pages/Privacy'), 'PrivacyManagement');
const PaymentManagement = safeLazy(() => import('./pages/PaymentManagement'), 'PaymentManagement');
const ManageStalls = safeLazy(() => import('./pages/Stalls'), 'ManageStalls');
const AssessmentsList = safeLazy(() => import('./pages/Assessments/AssessmentsList'), 'AssessmentsList');
const AssessmentCreate = safeLazy(() => import('./pages/Assessments/AssessmentCreate'), 'AssessmentCreate');
const AssessmentDetails = safeLazy(() => import('./pages/Assessments/AssessmentDetails'), 'AssessmentDetails');
const AssessmentLiveHost = safeLazy(() => import('./pages/Assessments/AssessmentLiveHost'), 'AssessmentLiveHost');
const AssessmentReportPage = safeLazy(() => import('./pages/Assessments/AssessmentReportPage'), 'AssessmentReportPage');
const AdminGalleryDashboard = safeLazy(() => import('./pages/Gallery/AdminGalleryDashboard'), 'AdminGalleryDashboard');
const AdminGalleryCreate = safeLazy(() => import('./pages/Gallery/AdminGalleryCreate'), 'AdminGalleryCreate');
const AdminGalleryDetails = safeLazy(() => import('./pages/Gallery/AdminGalleryDetails'), 'AdminGalleryDetails');

function PageLoadingFallback({ message = 'Loading institutional portal...' }: { message?: string }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 px-4">
      <div className="flex flex-col items-center space-y-4">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-kits-red border-t-transparent"></div>
        <p className="text-xs font-semibold text-gray-500 tracking-wider uppercase">
          {message}
        </p>
      </div>
    </div>
  );
}

function ScrollManager() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const prevPathnameRef = useRef<string | null>(null);
  const currentKeyRef = useRef<string>(location.key);

  useEffect(() => {
    initScrollRestoration();

    const handleScroll = () => {
      saveScrollPosition(currentKeyRef.current, {
        x: window.scrollX,
        y: window.scrollY,
      });
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useLayoutEffect(() => {
    currentKeyRef.current = location.key;

    applyNavigationScrollPolicy({
      navigationType,
      locationKey: location.key,
      currentPathname: location.pathname,
      previousPathname: prevPathnameRef.current,
      currentHash: location.hash,
      behavior: 'instant',
    });

    prevPathnameRef.current = location.pathname;
  }, [location.pathname, location.search, location.hash, location.key, navigationType]);

  return null;
}

function CoordinatorAssessmentRedirect() {
  const { assessmentId } = useParams<{ assessmentId?: string }>();
  return <Navigate to={assessmentId ? `/coordinator/assessments/${assessmentId}` : '/coordinator/assessments'} replace />;
}

function GalleryAdminRedirect() {
  const { galleryId } = useParams<{ galleryId?: string }>();
  return <Navigate to={galleryId ? `/admin/gallery/${galleryId}` : '/admin/gallery'} replace />;
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <ScrollManager />
        <Suspense fallback={<PageLoadingFallback />}>
          <Routes>
            <Route path="/" element={<Login />} />
            <Route path="/adminlogin" element={<Login />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            <Route path="/access-denied" element={<AccessDenied />} />
            <Route path="/coordinator" element={<CoordinatorProtectedRoute />}>
              <Route index element={<CoordinatorPortal />} />
              <Route path="select" element={<CoordinatorAssignmentSelect />} />
              <Route path="dashboard" element={<CoordinatorAssessmentDashboard initialTab="DASHBOARD" />} />
              <Route path="assessments" element={<CoordinatorAssessmentDashboard initialTab="MY_ASSESSMENTS" />} />
              <Route path="assessments/:assessmentId" element={<CoordinatorAssessmentDashboard initialTab="LIVE_CONSOLE" />} />
              <Route path="assessment-report/:assessmentId" element={<AssessmentReportPage />} />

              {/* Canonical Route Consolidations & Safe Redirects (Phase 8) */}
              <Route path="dashboard/:assessmentId" element={<CoordinatorAssessmentRedirect />} />
              <Route path="assessment-host" element={<Navigate to="/coordinator/assessments" replace />} />
              <Route path="assessment-host/:assessmentId" element={<CoordinatorAssessmentRedirect />} />
              <Route path="attempts" element={<CoordinatorAssessmentDashboard initialTab="PARTICIPANTS" />} />
              <Route path="results" element={<CoordinatorAssessmentDashboard initialTab="RESULTS" />} />
            </Route>
            <Route path="/payment-management" element={<PaymentManagerProtectedRoute />}>
              <Route index element={<PaymentManagement />} />
            </Route>
            <Route path="/analytics" element={<Navigate to="/admin/analytics" replace />} />
            <Route path="/manage-stalls" element={<Navigate to="/admin/stalls" replace />} />
            <Route path="/manage-gallery" element={<Navigate to="/admin/gallery" replace />} />
            <Route path="/gallery" element={<Navigate to="/admin/gallery" replace />} />
            <Route path="/gallery/:galleryId" element={<GalleryAdminRedirect />} />
            <Route path="/account" element={<Navigate to="/admin/account" replace />} />
            <Route path="/profile" element={<Navigate to="/admin/account" replace />} />

            {/* Protected Routes (ADMIN only) wrapped in Admin Shell */}
            <Route path="/admin" element={<ProtectedRoute />}>
              <Route element={<AdminLayout />}>
                <Route index element={<Dashboard />} />
                <Route path="analytics" element={<Analytics />} />
                <Route path="assessments" element={<AssessmentsList />} />
                <Route path="assessments/new" element={<AssessmentCreate />} />
                <Route path="assessments/:assessmentId" element={<AssessmentDetails />} />
                <Route path="assessments/:assessmentId/host" element={<AssessmentLiveHost />} />
                <Route path="assessments/:assessmentId/report" element={<AssessmentReportPage />} />
                <Route path="events" element={<EventsList />} />
                <Route path="gallery" element={<AdminGalleryDashboard />} />
                <Route path="gallery/new" element={<AdminGalleryCreate />} />
                <Route path="gallery/:galleryId" element={<AdminGalleryDetails />} />
                <Route path="stalls" element={<ManageStalls />} />
                <Route path="events/new" element={<CreateEvent />} />
                <Route path="events/:eventId" element={<EventDetails />} />
                <Route path="events/:eventId/edit" element={<EditEvent />} />

                {/* Operational Modules */}
                <Route path="coordinators" element={<CoordinatorsList />} />
                <Route path="registrations" element={<RegistrationsList />} />
                <Route path="payments" element={<PaymentsList />} />
                <Route path="attendance" element={<AttendanceList />} />
                <Route path="results" element={<ResultsList />} />
                <Route path="certificates" element={<Navigate to="/admin/results" replace />} />
                <Route path="feedback" element={<FeedbackList />} />
                <Route path="complaints" element={<ComplaintsList />} />
                <Route path="students" element={<StudentsList />} />
                <Route path="suspension-requests" element={<SuspensionRequestsList />} />
                <Route path="notifications" element={<NotificationsList />} />
                <Route path="privacy" element={<PrivacyManagement />} />
                <Route path="account" element={<AdminAccount />} />
                <Route path="profile" element={<Navigate to="/admin/account" replace />} />
                <Route path="audit-logs" element={<Navigate to="/admin" replace />} />
                
                {/* Category Routes */}
                <Route path="events/:eventId/categories/new" element={<CreateCategory />} />
                <Route path="events/:eventId/categories/:categoryId" element={<CategoryDetails />} />
                <Route path="events/:eventId/categories/:categoryId/edit" element={<EditCategory />} />
                
                {/* Sub-event Routes (under Category) */}
                <Route path="events/:eventId/categories/:categoryId/sub-events/new" element={<CreateSubEvent />} />
                <Route path="events/:eventId/categories/:categoryId/sub-events/:subEventId" element={<SubEventDetails />} />
                <Route path="events/:eventId/categories/:categoryId/sub-events/:subEventId/edit" element={<EditSubEvent />} />
                
                {/* Direct Sub-event Routes (under Event) */}
                <Route path="events/:eventId/sub-events/new" element={<CreateSubEvent />} />
                <Route path="events/:eventId/sub-events/:subEventId" element={<SubEventDetails />} />
                <Route path="events/:eventId/sub-events/:subEventId/edit" element={<EditSubEvent />} />
                
                {/* Invalid nested admin route -> 404 inside Admin shell */}
                <Route path="*" element={<NotFound />} />
              </Route>
            </Route>

            {/* Unmatched root route -> 404 */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
