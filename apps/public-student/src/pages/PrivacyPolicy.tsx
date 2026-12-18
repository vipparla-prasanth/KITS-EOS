import { useState, useMemo, useEffect } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { 
  ShieldCheck, 
  FileText, 
  Cookie, 
  Download,
  Search,
  ExternalLink,
  BookOpen,
  Info
} from 'lucide-react';
import { openCookiePreferencesModal } from '@kits-eos/shared';
import { downloadPrivacyPolicyPdf } from '../utils/institutionalLegalPdf';
import { INSTITUTIONAL_POLICY_CATALOG, INSTITUTIONAL_LEGAL_DISCLAIMER } from '@kits-eos/shared';

interface PolicySection {
  id: number;
  slug: string;
  title: string;
  content: React.ReactNode;
}

export function PrivacyPolicy() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'policy' 
    ? 'POLICY' 
    : searchParams.get('tab') === 'cookies' 
      ? 'COOKIES' 
      : 'NOTICE';

  const [activeTab, setActiveTab] = useState<'NOTICE' | 'POLICY' | 'COOKIES'>(initialTab);
  const [downloading, setDownloading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSectionSlug, setActiveSectionSlug] = useState<string | null>(null);

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'policy' && activeTab !== 'POLICY') setActiveTab('POLICY');
    else if (tabParam === 'cookies' && activeTab !== 'COOKIES') setActiveTab('COOKIES');
    else if (tabParam === 'notice' && activeTab !== 'NOTICE') setActiveTab('NOTICE');
  }, [searchParams]);

  const handleTabChange = (tab: 'NOTICE' | 'POLICY' | 'COOKIES') => {
    setActiveTab(tab);
    if (tab === 'NOTICE') setSearchParams({ tab: 'notice' });
    else if (tab === 'POLICY') setSearchParams({ tab: 'policy' });
    else if (tab === 'COOKIES') setSearchParams({ tab: 'cookies' });
  };

  const policyMeta = INSTITUTIONAL_POLICY_CATALOG.PRIVACY_POLICY;

  const handleDownloadPdf = async () => {
    try {
      setDownloading(true);
      await downloadPrivacyPolicyPdf();
    } catch (err) {
      console.error('Failed to generate Privacy Policy PDF:', err);
      alert('Unable to generate PDF document. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  // Full 26-Section Institutional Privacy Policy
  const policySections: PolicySection[] = useMemo(() => [
    {
      id: 1,
      slug: 'introduction-and-scope',
      title: '1. Introduction and Scope',
      content: (
        <div className="space-y-3">
          <p>
            This Institutional Privacy & Data Governance Policy ("Privacy Policy") governs the processing of personal data within the <strong>KITS-EOS (Event Operations System)</strong>, operated by <strong>KITS Akshar Institute of Technology (Autonomous)</strong> under the sponsorship of <strong>Krishnasai Educational Society (Reg. No: 487/2007)</strong>, Guntur, Andhra Pradesh, India ("Institution", "We", "Us").
          </p>
          <p>
            This policy applies to all students, faculty coordinators, external collegiate delegates, and administrators interacting with KITS-EOS web portals. It outlines our institutional commitments to personal data protection, transparency, and lawful academic administration.
          </p>
        </div>
      ),
    },
    {
      id: 2,
      slug: 'institutional-data-governance',
      title: '2. Institutional Data Governance Principles',
      content: (
        <div className="space-y-3">
          <p>
            Our data practices are governed in substantive alignment with India's <strong>Digital Personal Data Protection Act, 2023 (DPDPA 2023)</strong> and statutory university guidelines under the following core tenets:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Purpose Limitation:</strong> Personal data is processed strictly for authenticating participants, administering campus events, executing competitive assessments, and issuing verifiable academic credentials.</li>
            <li><strong>Data Minimization:</strong> We collect only the data elements strictly necessary to perform collegiate event operations.</li>
            <li><strong>Storage Security:</strong> Data is secured using encrypted transport (TLS 1.3), database Row-Level Security (RLS), and cryptographic password hashing.</li>
            <li><strong>No Commercial Exploitation:</strong> KITS-EOS strictly does not sell, rent, monetize, or disclose student data to third-party commercial marketing networks.</li>
          </ul>
        </div>
      ),
    },
    {
      id: 3,
      slug: 'categories-of-personal-information',
      title: '3. Categories of Personal Information Collected',
      content: (
        <div className="space-y-3">
          <p>We process the following categories of personal information:</p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border border-gray-200 rounded-xl overflow-hidden">
              <thead className="bg-gray-50 border-b border-gray-200 text-gray-700 font-bold">
                <tr>
                  <th className="p-3">Category</th>
                  <th className="p-3">Fields</th>
                  <th className="p-3">Operational Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-gray-600">
                <tr>
                  <td className="p-3 font-semibold text-gray-900">Academic Identity</td>
                  <td className="p-3">Full Legal Name, College Roll Number, College Name, Department, Section, Year of Study</td>
                  <td className="p-3">Student Profile Onboarding</td>
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-gray-900">Contact Details</td>
                  <td className="p-3">Registered Login Email, 10-digit Indian Mobile Number</td>
                  <td className="p-3">Authentication & Registration</td>
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-gray-900">Event & Team Records</td>
                  <td className="p-3">Sub-event selections, team names, team member roll numbers, leader flags</td>
                  <td className="p-3">Event Registration Workflows</td>
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-gray-900">Attendance Telemetry</td>
                  <td className="p-3">QR scan timestamps, coordinator ID stamp, physical venue check-ins</td>
                  <td className="p-3">Coordinator Contactless Scanner</td>
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-gray-900">Assessment & Scores</td>
                  <td className="p-3">MCQ answers, duration, submission timestamps, point evaluations, leaderboard rank</td>
                  <td className="p-3">Assessment Cockpit Evaluation</td>
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-gray-900">Financial References</td>
                  <td className="p-3">Payment mode (UPI/COD), 12-digit UPI UTR number, receipt screenshot file</td>
                  <td className="p-3">Payment Proof Upload Desk</td>
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-gray-900">Grievances & Feedback</td>
                  <td className="p-3">Star ratings, qualitative reviews, complaint descriptions, admin resolution notes</td>
                  <td className="p-3">Feedback & Complaint Center</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      ),
    },
    {
      id: 4,
      slug: 'purposes-of-data-processing',
      title: '4. Purposes of Data Processing',
      content: (
        <div className="space-y-3">
          <p>Personal data is processed exclusively for the following operational purposes:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Verifying student enrollment and institutional eligibility for collegiate competitions.</li>
            <li>Scheduling competition rounds and managing event slot capacities.</li>
            <li>Recording physical attendance at campus venues through encrypted QR code verification.</li>
            <li>Evaluating computer-based assessments, applying automated scoring rubrics, and computing speed bonuses.</li>
            <li>Rendering verifiable digital certificates with unique verification codes (`verify_code`).</li>
            <li>Generating mandatory institutional accreditation reports for NAAC, NBA, and statutory university inspections.</li>
          </ul>
        </div>
      ),
    },
    {
      id: 5,
      slug: 'student-identity-and-account',
      title: '5. Student Identity and Account Information',
      content: (
        <div className="space-y-3">
          <p>
            Student identity is anchored to an immutable institutional UUID and unique College Roll Number. Self-service profile updates are restricted to preserve academic integrity.
          </p>
          <p>
            Students are permitted one initial name edit to correct typographical errors; subsequent modifications require administrative review with collegiate photo-identification credentials.
          </p>
        </div>
      ),
    },
    {
      id: 6,
      slug: 'event-registration-data',
      title: '6. Event Registration and Participation Data',
      content: (
        <div className="space-y-3">
          <p>
            When registering for individual or team competitions, participant names and roll numbers are snapshotted to preserve historical competition rosters.
          </p>
          <p>
            Team leaders input team member roll numbers to verify team eligibility. Team members can view their participation status and access issued team certificates directly through their student portals.
          </p>
        </div>
      ),
    },
    {
      id: 7,
      slug: 'payment-information',
      title: '7. Payment-Related Information',
      content: (
        <div className="space-y-3">
          <p>
            KITS-EOS does not process or store credit card numbers, debit card PINs, CVVs, or net-banking passwords.
          </p>
          <p>
            For paid events, payment processing is executed via external UPI applications. KITS-EOS collects only the student-entered 12-digit transaction reference number and an uploaded screenshot of the payment receipt. Uploaded proofs are stored in secure, access-controlled Supabase storage buckets accessible solely to authorized finance coordinators and administrators for fee reconciliation.
          </p>
        </div>
      ),
    },
    {
      id: 8,
      slug: 'attendance-information',
      title: '8. Attendance Information and Venue QR Verification',
      content: (
        <div className="space-y-3">
          <p>
            Physical presence is authenticated via contactless QR code passes scanned by authorized event coordinators at campus entry points.
          </p>
          <p>
            The system records the exact check-in timestamp, scanned event ID, and coordinator identity. These records constitute authoritative proof of participation required for issuing certificates of completion and NAAC activity logs.
          </p>
        </div>
      ),
    },
    {
      id: 9,
      slug: 'assessment-and-academic-performance',
      title: '9. Assessment and Academic Performance Information',
      content: (
        <div className="space-y-3">
          <p>
            During online examinations and competitive quizzes, KITS-EOS records answer selections, submission timestamps, time remaining, and calculated scores.
          </p>
          <p>
            To uphold assessment integrity, client viewports monitor tab switching, fullscreen exits, and window blurring events. Correct answer keys, question explanations, and coordinator scoring keys are protected by database Row-Level Security and are never sent to candidate browsers during active testing.
          </p>
        </div>
      ),
    },
    {
      id: 10,
      slug: 'feedback-and-complaints-data',
      title: '10. Feedback and Complaint Information',
      content: (
        <div className="space-y-3">
          <p>
            Feedback ratings and written descriptions submitted by students are analyzed to improve event operations. Feedback is visible to authorized event coordinators in aggregated or attributed format as configured by the event.
          </p>
          <p>
            Complaints filed through the Grievance Desk are treated as confidential administrative matters and are accessible exclusively to assigned administrative investigators.
          </p>
        </div>
      ),
    },
    {
      id: 11,
      slug: 'uploaded-documents',
      title: '11. Uploaded Documents and Storage Governance',
      content: (
        <div className="space-y-3">
          <p>
            Files uploaded to KITS-EOS (such as paper presentation abstracts, slide decks, and payment screenshots) are stored in dedicated Supabase Storage buckets.
          </p>
          <p>
            Access to sensitive uploads (e.g. payment proofs) is guarded by short-lived, cryptographically signed URLs (valid for 300 seconds) issued strictly to authenticated users with authorized access permissions.
          </p>
        </div>
      ),
    },
    {
      id: 12,
      slug: 'authentication-and-technical-info',
      title: '12. Authentication and Technical Information',
      content: (
        <div className="space-y-3">
          <p>
            When connecting to KITS-EOS, technical operational data is collected to maintain session security and monitor platform health:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>IP addresses and browser user-agent strings recorded in security audit logs.</li>
            <li>Cryptographic JSON Web Tokens (JWT) stored in browser `localStorage` to preserve login sessions.</li>
            <li>Client-side draft autosave caches (`useFormDraft`) stored in local memory to recover form inputs during network interruptions.</li>
          </ul>
        </div>
      ),
    },
    {
      id: 13,
      slug: 'role-based-access',
      title: '13. Role-Based Access and Authorized Personnel',
      content: (
        <div className="space-y-3">
          <p>
            Access to personal data in KITS-EOS is strictly partitioned using PostgreSQL Row-Level Security (RLS) policies and Role-Based Access Control (RBAC):
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl space-y-1">
              <span className="font-bold text-gray-900 block">Students</span>
              <p className="text-gray-600">Access only their own profile, registered events, attendance stamps, certificates, and assessment reports.</p>
            </div>
            <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl space-y-1">
              <span className="font-bold text-gray-900 block">Event Coordinators</span>
              <p className="text-gray-600">Access only participants registered in their assigned events for check-ins, score entry, and paper evaluation.</p>
            </div>
            <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl space-y-1">
              <span className="font-bold text-gray-900 block">System Administrators</span>
              <p className="text-gray-600">Institutional oversight, privacy request resolution, overall result publishing, and audit inspection.</p>
            </div>
            <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl space-y-1">
              <span className="font-bold text-gray-900 block">Technical Service Providers</span>
              <p className="text-gray-600">Cloud hosting (Supabase) under strict infrastructure data processing and confidentiality agreements.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      id: 14,
      slug: 'data-storage-and-hosting',
      title: '14. Data Storage and Hosting Architecture',
      content: (
        <div className="space-y-3">
          <p>
            All production databases, user credentials, and file buckets are hosted on secure Supabase infrastructure utilizing enterprise PostgreSQL with automated point-in-time backups and TLS 1.3 encryption in transit.
          </p>
        </div>
      ),
    },
    {
      id: 15,
      slug: 'third-party-processors',
      title: '15. Third-Party Processors and Service Providers',
      content: (
        <div className="space-y-3">
          <p>
            We engage third-party processors solely for necessary infrastructure delivery:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Supabase Inc.:</strong> Cloud database hosting, PostgreSQL storage, and user authentication infrastructure.</li>
            <li><strong>Content Delivery Networks (CDN):</strong> Distribution of static web application assets (HTML/JS/CSS).</li>
          </ul>
          <p>We do not share student data with commercial analytics brokers, ad exchanges, or external marketing entities.</p>
        </div>
      ),
    },
    {
      id: 16,
      slug: 'data-retention-and-deletion',
      title: '16. Data Retention, Archival, and Deletion Governance',
      content: (
        <div className="space-y-3">
          <p>
            KITS-EOS distinguishes between operational data states, institutional archival mandates, and permanent deletion:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Account Deactivation:</strong> Students may deactivate their accounts from their profile. Deactivated accounts enter a 15-day recovery grace period. If unrecovered after 15 days, non-accredited personal data is queued for permanent deletion.</li>
            <li><strong>Account Replacement:</strong> When a student replaces their email, the previous email is archived in the replacement history table (`switched_back_at`), ensuring historical auditability while updating active authentication.</li>
            <li><strong>Institutional Accreditation Retention:</strong> Official winner rosters, attendance logs, and verified certificate records are retained as part of the institution's permanent academic record required for NAAC, NBA, and statutory accreditation inspections.</li>
            <li><strong>Retention Schedule Notice:</strong> Specific multi-year retention schedules beyond statutory academic requirements are subject to institutional review and approval by campus leadership.</li>
          </ul>
        </div>
      ),
    },
    {
      id: 17,
      slug: 'data-security-safeguards',
      title: '17. Data Security Safeguards',
      content: (
        <div className="space-y-3">
          <p>
            Technical and administrative safeguards implemented in KITS-EOS include:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Database engine-enforced PostgreSQL Row-Level Security (RLS) on all user data tables.</li>
            <li>Cryptographic password hashing utilizing bcrypt/argon2 algorithms.</li>
            <li>Session sliding window timeouts (15-minute inactivity threshold) with active warning modals.</li>
            <li>Short-lived signed URLs for storage objects preventing direct URL scraping.</li>
            <li>Append-only immutable audit logging for security-sensitive administrative actions.</li>
          </ul>
        </div>
      ),
    },
    {
      id: 18,
      slug: 'data-sharing-and-disclosure',
      title: '18. Data Sharing and Disclosure Circumstances',
      content: (
        <div className="space-y-3">
          <p>
            Personal data is never disclosed to commercial entities. Disclosures are strictly limited to:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Official campus event organizers and faculty conveners for competition logistics.</li>
            <li>Public Certificate Verification: Anyone presenting an authentic 8-character certificate verification code can view the recipient's name, roll number, event title, and award tier.</li>
            <li>Legal Obligations: Disclosures required by statutory law enforcement agencies or judicial orders under Indian law.</li>
          </ul>
        </div>
      ),
    },
    {
      id: 19,
      slug: 'student-rights',
      title: '19. Student Rights and Available Request Channels',
      content: (
        <div className="space-y-3">
          <p>
            In alignment with Section 11, 12, and 13 of the Digital Personal Data Protection Act, 2023, students enjoy recognized data rights:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Right to Access Information:</strong> View personal profiles, participation history, attendance marks, and certificates at any time.</li>
            <li><strong>Right to Data Portability:</strong> Download a verified JSON export of personal data from the Student Profile.</li>
            <li><strong>Right to Correction & Updating:</strong> Submit data correction requests through the In-App Privacy Request Desk.</li>
            <li><strong>Right to Erasure:</strong> Request deactivation and deletion of personal data not subject to statutory academic archival.</li>
            <li><strong>Right of Grievance Redressal:</strong> Submit privacy concerns directly to institutional reviewers through the portal.</li>
          </ul>
        </div>
      ),
    },
    {
      id: 20,
      slug: 'correction-and-updating',
      title: '20. Correction and Updating of Personal Information',
      content: (
        <div className="space-y-3">
          <p>
            Students can verify their registered profile data under the Profile tab. Minor updates to department sections can be executed directly.
          </p>
          <p>
            Official roll numbers and legal name corrections require submission of verified institutional identity card credentials to prevent academic credential fraud.
          </p>
        </div>
      ),
    },
    {
      id: 21,
      slug: 'account-replacement-privacy',
      title: '21. Account Replacement and Identity Continuity',
      content: (
        <div className="space-y-3">
          <p>
            The in-app Account Email Replacement workflow preserves privacy and data continuity:
          </p>
          <p>
            By executing email swaps in an atomic server-side transaction without external email verification links, student data remains within the institutional boundary. The student's permanent ID (`user_id`), competition history, and attendance records remain uninterrupted.
          </p>
        </div>
      ),
    },
    {
      id: 22,
      slug: 'cookies-and-storage',
      title: '22. Cookies and Browser Storage Governance',
      content: (
        <div className="space-y-3">
          <p>
            KITS-EOS employs zero third-party advertising cookies, marketing pixels, or tracking beacons.
          </p>
          <p>
            Browser storage is limited strictly to necessary authentication tokens (`localStorage`), session postponement state (`sessionStorage`), and optional client form draft autosaves. Students can inspect and manage storage preferences via the Cookie Preferences link in the footer.
          </p>
        </div>
      ),
    },
    {
      id: 23,
      slug: 'minors-and-safeguards',
      title: '23. Children / Minors and Collegiate Safeguards',
      content: (
        <div className="space-y-3">
          <p>
            KITS-EOS is designed exclusively for collegiate higher education students (typically aged 17 and older). Account creation is validated against institutional roll numbers. We do not track or profile children for behavioral advertising.
          </p>
        </div>
      ),
    },
    {
      id: 24,
      slug: 'breach-response-procedures',
      title: '24. Personal Data Breach Response Procedures',
      content: (
        <div className="space-y-3">
          <p>
            In the unlikely event of a security incident affecting personal data, the institutional technical team follows a structured incident response protocol:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Immediate containment, session invalidation, and vulnerability isolation.</li>
            <li>Comprehensive forensic evaluation of affected database rows and logs.</li>
            <li>Notification to institutional leadership and affected participants as prescribed under applicable Indian regulations.</li>
          </ul>
        </div>
      ),
    },
    {
      id: 25,
      slug: 'grievance-contact-info',
      title: '25. Grievance and Privacy Contact Information',
      content: (
        <div className="space-y-3">
          <p>
            Students may raise data protection inquiries, correction requests, or grievances through the following institutional channels:
          </p>
          <div className="p-4 rounded-2xl bg-blue-50/70 border border-blue-200 text-xs space-y-1 text-blue-950">
            <p className="font-bold text-gray-900">KITS-EOS Data Governance Desk</p>
            <p>Central Event Operations Cell, KITS Akshar Institute of Technology</p>
            <p>Administered by: Krishnasai Educational Society (Reg. No: 487/2007)</p>
            <p>Campus: Guntur, Andhra Pradesh, India</p>
            <p>Primary Channel: In-App Privacy Request Portal (`Student Portal → Profile → Privacy & Data Governance → Submit Request`)</p>
          </div>
          <p className="text-[11px] text-gray-500">
            Designation of the official Data Protection Officer / Grievance Officer and dedicated institutional email is subject to final administrative notification by campus leadership upon Version 4.0 ratification.
          </p>
        </div>
      ),
    },
    {
      id: 26,
      slug: 'policy-changes-effective-date',
      title: '26. Policy Changes and Effective Date',
      content: (
        <div className="space-y-3">
          <p>
            This document represents <strong>Version 4.0</strong> of the KITS-EOS Privacy Policy.
          </p>
          <p>
            Historical acknowledgment records (e.g. Version 1.0) are immutably preserved in the audit log archive. Material updates will be highlighted on the student portal. Active ratification by the authorized institutional representative of KITS Akshar Institute of Technology governs final enforcement.
          </p>
        </div>
      ),
    },
  ], []);

  const filteredSections = useMemo(() => {
    if (!searchQuery.trim()) return policySections;
    const q = searchQuery.toLowerCase();
    return policySections.filter(
      (s) => s.title.toLowerCase().includes(q) || s.slug.includes(q)
    );
  }, [policySections, searchQuery]);

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-16 font-sans">
      {/* Header Banner */}
      <div className="bg-white rounded-3xl border border-gray-200 p-6 sm:p-10 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-black bg-blue-50 text-kits-blue border border-blue-100 self-start">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Institutional Privacy & Data Governance</span>
          </div>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={downloading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-kits-blue hover:bg-[#002244] text-white text-xs font-bold transition shadow-2xs disabled:opacity-50 cursor-pointer self-start sm:self-auto shrink-0"
            title="Download Official KITS-EOS Privacy Policy (PDF)"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{downloading ? 'Generating PDF...' : 'Download Official PDF (v4.0)'}</span>
          </button>
        </div>

        <h1 className="text-2xl sm:text-4xl font-black text-gray-900 tracking-tight">
          Privacy Policy <span className="text-kits-blue">& Student Transparency Notice</span>
        </h1>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs text-gray-500 font-medium">
          <span className="font-semibold text-gray-700">{INSTITUTIONAL_LEGAL_DISCLAIMER.institution}</span>
          <span>•</span>
          <span className="font-mono font-bold text-kits-blue bg-blue-50 border border-blue-100 px-2 py-0.5 rounded">
            Version 4.0
          </span>
          <span>•</span>
          <span>Effective: {policyMeta.effectiveDate}</span>
          <span>•</span>
          <span>Updated: {policyMeta.lastUpdated}</span>
        </div>

        {/* Institutional Ratification Notice */}
        <div className="p-4 rounded-2xl bg-amber-50/80 border border-amber-200 text-xs text-amber-950 space-y-1">
          <div className="font-black flex items-center gap-1.5 text-amber-900">
            <ShieldCheck className="h-4 w-4 shrink-0 text-amber-700" />
            <span>Institutional Governance Notice — Version 4.0 Ratification</span>
          </div>
          <p className="leading-relaxed text-[11.5px]">
            {INSTITUTIONAL_LEGAL_DISCLAIMER.approvalNotice}
          </p>
        </div>
      </div>

      {/* Primary Tab Navigation: Notice vs Full Policy vs Cookies */}
      <div className="flex border-b border-gray-200 gap-2 overflow-x-auto text-xs font-bold bg-white p-2 rounded-2xl border shadow-2xs">
        <button
          type="button"
          onClick={() => handleTabChange('NOTICE')}
          className={`py-2.5 px-4 rounded-xl transition cursor-pointer flex items-center gap-2 ${
            activeTab === 'NOTICE'
              ? 'bg-kits-blue text-white font-black shadow-xs'
              : 'text-gray-600 hover:bg-gray-100'
          }`}
        >
          <Info className="h-4 w-4" />
          <span>Student Privacy Notice (v4.0 Summary)</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('POLICY')}
          className={`py-2.5 px-4 rounded-xl transition cursor-pointer flex items-center gap-2 ${
            activeTab === 'POLICY'
              ? 'bg-kits-blue text-white font-black shadow-xs'
              : 'text-gray-600 hover:bg-gray-100'
          }`}
        >
          <FileText className="h-4 w-4" />
          <span>Full Privacy Policy ({policySections.length} Sections)</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('COOKIES')}
          className={`py-2.5 px-4 rounded-xl transition cursor-pointer flex items-center gap-2 ${
            activeTab === 'COOKIES'
              ? 'bg-kits-blue text-white font-black shadow-xs'
              : 'text-gray-600 hover:bg-gray-100'
          }`}
        >
          <Cookie className="h-4 w-4" />
          <span>Cookie & Storage Governance</span>
        </button>
      </div>

      {/* TAB 1: STUDENT PRIVACY NOTICE (CONCISE SUMMARY) */}
      {activeTab === 'NOTICE' && (
        <div className="bg-white rounded-3xl border border-gray-200 p-6 sm:p-10 shadow-2xs space-y-8 text-xs sm:text-sm text-gray-700 leading-relaxed">
          <div className="border-b border-gray-100 pb-4">
            <h2 className="text-xl font-black text-gray-900 tracking-tight flex items-center gap-2">
              <ShieldCheck className="h-6 w-6 text-kits-blue" />
              <span>Student Privacy Notice (Version 4.0)</span>
            </h2>
            <p className="text-xs text-gray-500 mt-1">
              A plain-language summary of how your personal data is collected, used, and safeguarded by KITS-EOS under Indian data governance standards.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200/80 space-y-1.5">
              <span className="font-bold text-gray-900 flex items-center gap-1.5 text-xs">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-kits-blue text-[10px] font-black flex items-center justify-center">1</span>
                Who Operates KITS-EOS
              </span>
              <p className="text-gray-600 text-[11.5px] leading-relaxed">
                Operated by <strong>KITS Akshar Institute of Technology (Autonomous)</strong>, sponsored by Krishnasai Educational Society (Reg. No: 487/2007), Guntur, Andhra Pradesh.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200/80 space-y-1.5">
              <span className="font-bold text-gray-900 flex items-center gap-1.5 text-xs">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-kits-blue text-[10px] font-black flex items-center justify-center">2</span>
                What Information We Collect
              </span>
              <p className="text-gray-600 text-[11.5px] leading-relaxed">
                Your full legal name, college roll number, academic department, section, year of study, contact phone number, and registered login email.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200/80 space-y-1.5">
              <span className="font-bold text-gray-900 flex items-center gap-1.5 text-xs">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-kits-blue text-[10px] font-black flex items-center justify-center">3</span>
                Why We Collect It
              </span>
              <p className="text-gray-600 text-[11.5px] leading-relaxed">
                To manage event registrations, coordinate competition teams, scan contactless attendance at venues, evaluate tests, and issue verified certificates.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200/80 space-y-1.5">
              <span className="font-bold text-gray-900 flex items-center gap-1.5 text-xs">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-kits-blue text-[10px] font-black flex items-center justify-center">4</span>
                How Your Information Is Used
              </span>
              <p className="text-gray-600 text-[11.5px] leading-relaxed">
                Used strictly for institutional collegiate operations. <strong>We never sell, rent, or monetize your data</strong>, and we show zero advertisements.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200/80 space-y-1.5">
              <span className="font-bold text-gray-900 flex items-center gap-1.5 text-xs">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-kits-blue text-[10px] font-black flex items-center justify-center">5</span>
                Who Has Access (Role-Based)
              </span>
              <p className="text-gray-600 text-[11.5px] leading-relaxed">
                You can see your own data. Event coordinators see only attendees in their assigned event. System administrators oversee overall institutional operations.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200/80 space-y-1.5">
              <span className="font-bold text-gray-900 flex items-center gap-1.5 text-xs">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-kits-blue text-[10px] font-black flex items-center justify-center">6</span>
                Technical Service Providers
              </span>
              <p className="text-gray-600 text-[11.5px] leading-relaxed">
                Hosted securely on Supabase cloud infrastructure with automated database backups, encrypted network transport, and PostgreSQL engine protections.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200/80 space-y-1.5">
              <span className="font-bold text-gray-900 flex items-center gap-1.5 text-xs">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-kits-blue text-[10px] font-black flex items-center justify-center">7</span>
                How Data Is Protected
              </span>
              <p className="text-gray-600 text-[11.5px] leading-relaxed">
                TLS 1.3 encryption in transit, bcrypt/argon2 password hashing, PostgreSQL Row-Level Security, and 15-minute sliding session timeouts.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200/80 space-y-1.5">
              <span className="font-bold text-gray-900 flex items-center gap-1.5 text-xs">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-kits-blue text-[10px] font-black flex items-center justify-center">8</span>
                Data Retention & Archival
              </span>
              <p className="text-gray-600 text-[11.5px] leading-relaxed">
                Retained during active participation and for statutory accreditation records (NAAC audit trail). Deactivated accounts enjoy a 15-day recovery window.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200/80 space-y-1.5">
              <span className="font-bold text-gray-900 flex items-center gap-1.5 text-xs">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-kits-blue text-[10px] font-black flex items-center justify-center">9</span>
                Your Privacy Rights
              </span>
              <p className="text-gray-600 text-[11.5px] leading-relaxed">
                You can review your data, download a portable JSON export, submit correction requests, and manage preferences under your Student Profile.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200/80 space-y-1.5">
              <span className="font-bold text-gray-900 flex items-center gap-1.5 text-xs">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-kits-blue text-[10px] font-black flex items-center justify-center">10</span>
                How to Raise Privacy Concerns
              </span>
              <p className="text-gray-600 text-[11.5px] leading-relaxed">
                Submit an inquiry directly through the In-App Privacy Request queue (`Student Profile → Privacy & Data Governance → Submit Request`).
              </p>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-blue-50/70 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <span className="font-bold text-blue-950 block">Need Complete Details?</span>
              <p className="text-blue-900 text-[11.5px]">
                Read the comprehensive 26-section Institutional Privacy Policy covering technical architecture and legal frameworks.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleTabChange('POLICY')}
              className="px-4 py-2 rounded-xl bg-kits-blue text-white font-bold hover:bg-blue-800 transition shadow-2xs shrink-0 cursor-pointer"
            >
              Read Full 26-Section Policy
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: FULL PRIVACY POLICY (26 SECTIONS) */}
      {activeTab === 'POLICY' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Table of Contents */}
          <div className="hidden lg:block lg:col-span-4 space-y-4">
            <div className="bg-white rounded-3xl border border-gray-200 p-5 shadow-2xs sticky top-24 max-h-[calc(100vh-8rem)] overflow-y-auto space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-gray-100">
                <span className="text-xs font-black uppercase tracking-wider text-gray-900 flex items-center gap-1.5">
                  <BookOpen className="h-3.5 w-3.5 text-kits-blue" />
                  <span>Sections ({policySections.length})</span>
                </span>
              </div>

              <div className="relative">
                <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter privacy sections..."
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-gray-200 rounded-xl focus:ring-1 focus:ring-kits-blue focus:border-kits-blue"
                />
              </div>

              <nav className="space-y-1 text-xs">
                {filteredSections.map((sec) => (
                  <a
                    key={sec.id}
                    href={`#${sec.slug}`}
                    onClick={() => setActiveSectionSlug(sec.slug)}
                    className={`block px-2.5 py-1.5 rounded-lg transition truncate ${
                      activeSectionSlug === sec.slug
                        ? 'bg-blue-50 text-kits-blue font-bold'
                        : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                    }`}
                    title={sec.title}
                  >
                    {sec.title}
                  </a>
                ))}
              </nav>

              <div className="pt-3 border-t border-gray-100 space-y-2 text-[11px]">
                <Link
                  to="/terms"
                  className="flex items-center justify-between text-kits-red font-bold hover:underline"
                >
                  <span>View Terms & Conditions (v4.0)</span>
                  <ExternalLink className="h-3 w-3" />
                </Link>
                <button
                  type="button"
                  onClick={() => handleTabChange('NOTICE')}
                  className="flex items-center justify-between text-gray-600 font-medium hover:text-gray-900 w-full text-left cursor-pointer"
                >
                  <span>Student Privacy Notice Summary</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>

          {/* Right Content Stream */}
          <div className="lg:col-span-8 bg-white rounded-3xl border border-gray-200 p-6 sm:p-10 shadow-2xs space-y-10 text-xs sm:text-sm text-gray-700 leading-relaxed">
            {filteredSections.map((sec, idx) => (
              <section
                key={sec.id}
                id={sec.slug}
                className={`space-y-3 scroll-mt-28 ${idx > 0 ? 'border-t border-gray-100 pt-8' : ''}`}
              >
                <h2 className="text-base sm:text-lg font-black text-gray-900 tracking-tight flex items-center gap-2">
                  <span className="h-6 w-6 rounded-lg bg-blue-50 text-kits-blue flex items-center justify-center text-xs font-bold shrink-0">
                    {sec.id}
                  </span>
                  <span>{sec.title.replace(/^\d+\.\s*/, '')}</span>
                </h2>
                {sec.content}
              </section>
            ))}

            {filteredSections.length === 0 && (
              <div className="py-12 text-center text-gray-400 text-xs">
                No privacy sections match your filter "{searchQuery}".
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: COOKIES & LOCAL STORAGE GOVERNANCE */}
      {activeTab === 'COOKIES' && (
        <div className="bg-white rounded-3xl border border-gray-200 p-6 sm:p-10 shadow-2xs space-y-6 text-xs sm:text-sm text-gray-700 leading-relaxed">
          <div className="border-b border-gray-100 pb-4">
            <h2 className="text-xl font-black text-gray-900 tracking-tight flex items-center gap-2">
              <Cookie className="h-6 w-6 text-kits-blue" />
              <span>Cookie & Local Storage Governance</span>
            </h2>
            <p className="text-xs text-gray-500 mt-1">
              Transparent explanation of local storage usage and client-side caching.
            </p>
          </div>

          <div className="space-y-4">
            <p>
              KITS-EOS adheres to a strict <strong>Zero Third-Party Advertising Tracker</strong> policy. We do not use advertising pixels, cross-site tracking scripts, or commercial tracking cookies.
            </p>

            <div className="space-y-3">
              <div className="p-4 bg-gray-50 border border-gray-200 rounded-2xl space-y-1">
                <span className="font-bold text-gray-900 text-xs block">1. Essential Authentication Tokens (localStorage)</span>
                <p className="text-xs text-gray-600 leading-relaxed">
                  Cryptographically signed session tokens (`sb-*-auth-token`) stored locally in your browser to maintain your login session across page refreshes. These tokens are transmitted exclusively over TLS 1.3 encrypted connections.
                </p>
              </div>

              <div className="p-4 bg-gray-50 border border-gray-200 rounded-2xl space-y-1">
                <span className="font-bold text-gray-900 text-xs block">2. In-Memory Session Storage (sessionStorage)</span>
                <p className="text-xs text-gray-600 leading-relaxed">
                  Temporary state flags such as `kits_eos_privacy_postponed_version` (when choosing "Review Later") and replacement popup dismissal markers. These are automatically cleared when you close your browser tab or log out.
                </p>
              </div>

              <div className="p-4 bg-gray-50 border border-gray-200 rounded-2xl space-y-1">
                <span className="font-bold text-gray-900 text-xs block">3. Form Draft Autosaves (Functional Storage)</span>
                <p className="text-xs text-gray-600 leading-relaxed">
                  Temporary client-side drafts for long forms (such as complex sub-event registration and assessment answers) to protect candidates against sudden power loss or network disconnection.
                </p>
              </div>
            </div>

            <div className="pt-4 border-t border-gray-100 flex items-center justify-between">
              <div>
                <span className="font-bold text-gray-900 text-xs block">Manage Cookie Preferences</span>
                <p className="text-[11px] text-gray-500">Inspect or adjust your optional functional preferences.</p>
              </div>
              <button
                type="button"
                onClick={openCookiePreferencesModal}
                className="px-4 py-2 bg-kits-blue text-white rounded-xl text-xs font-bold hover:bg-blue-800 transition cursor-pointer shadow-2xs"
              >
                Open Cookie Settings
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
