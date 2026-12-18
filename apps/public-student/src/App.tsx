import { useEffect, useLayoutEffect, useRef, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigationType } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { StudentLayout } from './components/layout/StudentLayout';
import { safeLazy } from './utils/safeLazy';
import {
  initScrollRestoration,
  applyNavigationScrollPolicy,
  saveScrollPosition,
} from '@kits-eos/shared/src/utils/scrollRestoration';

// Route-level code-split pages with resilient safeLazy loading
import { Home } from './pages/Home';
const ResetPassword = safeLazy(() => import('./pages/ResetPassword'), 'ResetPassword');
const AboutKeos = safeLazy(() => import('./pages/AboutKeos'), 'AboutKeos');
const Vision = safeLazy(() => import('./pages/Vision'), 'Vision');
const ContactCoordinators = safeLazy(() => import('./pages/ContactCoordinators'), 'ContactCoordinators');
const TechSupport = safeLazy(() => import('./pages/TechSupport'), 'TechSupport');
const TermsAndConditions = safeLazy(() => import('./pages/TermsAndConditions'), 'TermsAndConditions');
const PrivacyPolicy = safeLazy(() => import('./pages/PrivacyPolicy'), 'PrivacyPolicy');
const PublicCertificateVerification = safeLazy(() => import('./pages/PublicCertificateVerification'), 'PublicCertificateVerification');
const NotFound = safeLazy(() => import('./pages/NotFound'), 'NotFound');
const EventsList = safeLazy(() => import('./pages/EventsList'), 'EventsList');
const EventDetails = safeLazy(() => import('./pages/EventDetails'), 'EventDetails');
const CategoryDetails = safeLazy(() => import('./pages/CategoryDetails'), 'CategoryDetails');
const SubEventDetails = safeLazy(() => import('./pages/SubEventDetails'), 'SubEventDetails');
const Login = safeLazy(() => import('./pages/Login'), 'Login');
const ForgotPassword = safeLazy(() => import('./pages/ForgotPassword'), 'ForgotPassword');
const CompleteProfile = safeLazy(() => import('./pages/CompleteProfile'), 'CompleteProfile');
const SubEventRegister = safeLazy(() => import('./pages/SubEventRegister'), 'SubEventRegister');
const MyRegistrations = safeLazy(() => import('./pages/MyRegistrations'), 'MyRegistrations');
const StudentDashboard = safeLazy(() => import('./pages/StudentDashboard'), 'StudentDashboard');
const StudentAttendance = safeLazy(() => import('./pages/StudentAttendance'), 'StudentAttendance');
const StudentCertificates = safeLazy(() => import('./pages/StudentCertificates'), 'StudentCertificates');
const StudentFeedback = safeLazy(() => import('./pages/StudentFeedback'), 'StudentFeedback');
const StudentComplaints = safeLazy(() => import('./pages/StudentComplaints'), 'StudentComplaints');
const StudentNotifications = safeLazy(() => import('./pages/StudentNotifications'), 'StudentNotifications');
const Profile = safeLazy(() => import('./pages/Profile'), 'Profile');
const StallsDirectory = safeLazy(() => import('./pages/Stalls'), 'StallsDirectory');
const StudentGalleryList = safeLazy(() => import('./pages/Gallery/StudentGalleryList'), 'StudentGalleryList');
const StudentGalleryView = safeLazy(() => import('./pages/Gallery/StudentGalleryView'), 'StudentGalleryView');

// Assessments System
const AssessmentsDirectory = safeLazy(() => import('./pages/Assessments/AssessmentsDirectory'), 'AssessmentsDirectory');
const AssessmentPreExam = safeLazy(() => import('./pages/Assessments/AssessmentPreExam'), 'AssessmentPreExam');
const AssessmentAttempt = safeLazy(() => import('./pages/Assessments/AssessmentAttempt'), 'AssessmentAttempt');
const AssessmentResult = safeLazy(() => import('./pages/Assessments/AssessmentResult'), 'AssessmentResult');
const GlobalLeaderboard = safeLazy(() => import('./pages/Assessments/GlobalLeaderboard'), 'GlobalLeaderboard');

import { StudentPageLoadingFallback } from './components/ui/StudentPageLoadingFallback';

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

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <ScrollManager />
        <Suspense fallback={<StudentPageLoadingFallback />}>
          <Routes>
            {/* Public & Student Shared Institutional Shell */}
            <Route element={<StudentLayout />}>
              {/* 1. Public Master Pages */}
              <Route path="/" element={<Home />} />
              <Route path="/about-keos" element={<AboutKeos />} />
              <Route path="/vision" element={<Vision />} />
              <Route path="/contact-coordinators" element={<ContactCoordinators />} />
              <Route path="/tech-support" element={<TechSupport />} />
              <Route path="/team" element={<TechSupport />} />
              <Route path="/meet-the-team" element={<TechSupport />} />
              <Route path="/terms" element={<TermsAndConditions />} />
              <Route path="/privacy" element={<PrivacyPolicy />} />
              <Route path="/cookies" element={<PrivacyPolicy />} />
              <Route path="/cookie-policy" element={<PrivacyPolicy />} />

              {/* 2. Public Event Hierarchy & Stalls */}
              <Route path="/events" element={<EventsList />} />
              <Route path="/gallery" element={<StudentGalleryList />} />
              <Route path="/gallery/:galleryId" element={<StudentGalleryView />} />
              <Route path="/stalls" element={<StallsDirectory />} />
              <Route path="/events/:eventId" element={<EventDetails />} />
              <Route path="/events/:eventId/categories/:categoryId" element={<CategoryDetails />} />
              <Route path="/events/:eventId/sub-events/:subEventId" element={<SubEventDetails />} />
              <Route path="/events/:eventId/categories/:categoryId/sub-events/:subEventId" element={<SubEventDetails />} />

              {/* 3. Public Certificate Verification (No Login Required) */}
              <Route path="/verify" element={<PublicCertificateVerification />} />
              <Route path="/verify/:certId" element={<PublicCertificateVerification />} />
              <Route path="/verify-certificate" element={<PublicCertificateVerification />} />
              <Route path="/verify-certificate/:certId" element={<PublicCertificateVerification />} />

              {/* 3b. Assessment Platform Operations (Guest & Authenticated) */}
              <Route path="/assessments" element={<AssessmentsDirectory />} />
              <Route path="/assessments/leaderboard" element={<GlobalLeaderboard />} />
              <Route path="/assessments/:assessmentId" element={<AssessmentPreExam />} />
              <Route path="/assessments/:assessmentId/attempt" element={<AssessmentAttempt />} />
              <Route path="/assessments/:assessmentId/result" element={<AssessmentResult />} />

              {/* 4. Student Authentication & Onboarding */}
              <Route path="/login" element={<Login />} />
              <Route path="/signup" element={<Login />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/complete-profile" element={<CompleteProfile />} />
              <Route path="/student" element={<Navigate to="/dashboard" replace />} />

              {/* 5. Protected Student Operations */}
              <Route element={<ProtectedRoute />}>
                <Route path="/dashboard" element={<StudentDashboard />} />
                <Route path="/events/:eventId/sub-events/:subEventId/register" element={<SubEventRegister />} />
                <Route path="/events/:eventId/categories/:categoryId/sub-events/:subEventId/register" element={<SubEventRegister />} />
                <Route path="/my-registrations" element={<MyRegistrations />} />
                <Route path="/registrations" element={<MyRegistrations />} />
                <Route path="/attendance" element={<StudentAttendance />} />
                <Route path="/certificates" element={<StudentCertificates />} />
                <Route path="/achievements" element={<StudentCertificates />} />
                <Route path="/results" element={<StudentCertificates />} />
                <Route path="/feedback" element={<StudentFeedback />} />
                <Route path="/complaints" element={<StudentComplaints />} />
                <Route path="/notifications" element={<StudentNotifications />} />
                <Route path="/profile" element={<Profile />} />
              </Route>

              {/* 404 Not Found Handling */}
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}
