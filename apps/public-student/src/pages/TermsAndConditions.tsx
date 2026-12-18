import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { 
  FileText, 
  AlertTriangle,
  Download,
  Search,
  ExternalLink,
  ShieldCheck,
  BookOpen
} from 'lucide-react';
import { downloadTermsAndConditionsPdf } from '../utils/institutionalLegalPdf';
import { INSTITUTIONAL_POLICY_CATALOG, INSTITUTIONAL_LEGAL_DISCLAIMER } from '@kits-eos/shared';

interface PolicySection {
  id: number;
  slug: string;
  title: string;
  content: React.ReactNode;
}

export function TermsAndConditions() {
  const [downloading, setDownloading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSectionSlug, setActiveSectionSlug] = useState<string | null>(null);

  const policyMeta = INSTITUTIONAL_POLICY_CATALOG.TERMS_AND_CONDITIONS;

  const handleDownloadPdf = async () => {
    try {
      setDownloading(true);
      await downloadTermsAndConditionsPdf();
    } catch (err) {
      console.error('Failed to generate Terms & Conditions PDF:', err);
      alert('Unable to generate PDF document. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  const sections: PolicySection[] = useMemo(() => [
    {
      id: 1,
      slug: 'introduction-and-acceptance',
      title: '1. Introduction and Acceptance',
      content: (
        <div className="space-y-3">
          <p>
            These Institutional Regulations & Terms of Service ("Terms") constitute a legally binding agreement between you ("Student", "User", "Participant") and <strong>KITS Akshar Institute of Technology</strong> (Autonomous), administered under the aegis of <strong>Krishnasai Educational Society (Reg. No: 487/2007)</strong>, Guntur, Andhra Pradesh, India ("Institution", "We", "Us").
          </p>
          <p>
            By accessing, creating an account on, or participating in campus competitions, assessments, and technical symposia through the <strong>KITS-EOS (Event Operations System)</strong> platform, you explicitly represent that you have read, understood, and agreed to be bound by these Terms, the KITS-EOS Privacy Policy (Version 4.0), and all specific operational circulars published for individual events.
          </p>
          <p>
            If you do not agree to these Terms, you must immediately cease all access to the platform and refrain from registering for any institutionally hosted events or examinations.
          </p>
        </div>
      ),
    },
    {
      id: 2,
      slug: 'definitions',
      title: '2. Definitions and Platform Scope',
      content: (
        <div className="space-y-2.5">
          <p>Throughout these Terms, the following terms carry specific operational meanings:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>"KITS-EOS":</strong> The proprietary institutional web application suite comprising the Student Portal, Admin Portal, Coordinator Portal, and backend operational database services.</li>
            <li><strong>"Student Identity":</strong> The immutable record comprising the user's institutional UUID, verified College Roll Number, Full Legal Name, and Departmental affiliation.</li>
            <li><strong>"Event & Sub-Event":</strong> Departmental symposia, hackathons, academic paper presentations, technical workshops, cultural meets, or athletic contests managed within the system.</li>
            <li><strong>"Assessment Cockpit":</strong> The controlled, timed digital environment in KITS-EOS where candidates sit for computer-based tests and competitive quizzes.</li>
            <li><strong>"Contactless QR Pass":</strong> The encrypted digital pass issued to verified registrants for physical attendance scanning at campus venues.</li>
            <li><strong>"Coordinators":</strong> Authorized institutional faculty and student conveners entrusted with verified venue check-ins, score entries, and cohort oversight.</li>
          </ul>
        </div>
      ),
    },
    {
      id: 3,
      slug: 'eligibility-and-student-identity',
      title: '3. Eligibility and Student Identity',
      content: (
        <div className="space-y-3">
          <p>
            Registration is strictly restricted to currently enrolled students of KITS Akshar Institute of Technology and invited bona fide collegiate delegates from recognized higher educational institutions.
          </p>
          <div className="p-3.5 rounded-2xl bg-red-50/70 border border-red-200 text-red-950 font-medium text-xs space-y-1">
            <div className="font-bold flex items-center gap-1.5 text-red-900">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Strict Prohibition on Duplicate Accounts & Impersonation</span>
            </div>
            <p>
              Each student roll number is unique in KITS-EOS. Creating duplicate accounts, borrowing roll numbers, falsifying department affiliations, or registering proxy candidates is strictly prohibited. Violations lead to immediate suspension and disciplinary inquiry under institutional conduct rules.
            </p>
          </div>
        </div>
      ),
    },
    {
      id: 4,
      slug: 'account-creation-responsibilities',
      title: '4. Account Creation and Account Responsibilities',
      content: (
        <div className="space-y-3">
          <p>
            Account creation requires providing your legal full name, verified roll number, 10-digit Indian mobile number, college, academic department, section, and year of study (1st through 4th Year).
          </p>
          <p>
            You are exclusively responsible for maintaining the accuracy of your academic profile and safeguarding your device credentials. Any submission, registration, or assessment attempt executed under your account is authoritatively attributed to you.
          </p>
        </div>
      ),
    },
    {
      id: 5,
      slug: 'authentication-and-account-security',
      title: '5. Authentication and Account Security',
      content: (
        <div className="space-y-3">
          <p>
            KITS-EOS employs enterprise-grade authentication powered by Supabase Auth with bcrypt/argon2 credential hashing and cryptographically signed JSON Web Tokens (JWT) transmitted over TLS 1.3 encrypted connections.
          </p>
          <p>
            To protect student sessions against unattended campus terminal hijacking, KITS-EOS implements an active 15-minute sliding session inactivity lifecycle. When inactivity is detected, an on-screen warning countdown is triggered, followed by automatic session expiration and local storage cleansing.
          </p>
        </div>
      ),
    },
    {
      id: 6,
      slug: 'accuracy-of-submitted-information',
      title: '6. Accuracy of Submitted Information',
      content: (
        <div className="space-y-3">
          <p>
            Students have an affirmative duty to submit truthful information. Student names printed on digital credentials, merit certificates, and NAAC accreditation audit logs are directly derived from the validated student profile snapshot.
          </p>
          <p>
            To prevent fraud and maintain institutional audit integrity, self-service name changes are locked after one initial edit. Further corrections require administrative review with valid college identity card proof.
          </p>
        </div>
      ),
    },
    {
      id: 7,
      slug: 'account-replacement-and-email-changes',
      title: '7. Account Replacement and Email Changes (In-App Workflow)',
      content: (
        <div className="space-y-3">
          <p>
            Recognizing that collegiate students may lose access to secondary email addresses or transition to official institutional domains, KITS-EOS provides a controlled, secure <strong>Account Email Replacement Workflow</strong> governed entirely inside the application:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Request Initiation:</strong> Students submit an email replacement request from their profile with justification and explicit preliminary terms agreement.</li>
            <li><strong>Administrative Oversight:</strong> Institutional administrators review the request and approve or reject it based on academic validity.</li>
            <li><strong>In-App Confirmation & Terms Agreement:</strong> Upon approval, the student is prompted within the portal to review the replacement terms and manually re-enter the approved email address in two identical verification fields.</li>
            <li><strong>Zero External Link/OTP Dependency:</strong> The replacement does not depend on sending external email provider links or OTPs, preventing delivery failures. Matching the address confirms intent; students acknowledge this does not independently verify external mailbox accessibility.</li>
            <li><strong>Identity Continuity:</strong> The replacement is executed in a single atomic server transaction updating both application and authentication records. The permanent student UUID (`user_id`), roll number, registrations, attendance records, certificates, and assessments remain connected without disruption.</li>
            <li><strong>Rollback ("Switch Back") Privilege:</strong> Completed replacements allow the student to immediately switch back to their previously registered email address directly from their profile at any time.</li>
            <li><strong>Multi-Replacement Support:</strong> After a replacement cycle completes, a student may submit a subsequent replacement request subject to fresh administrative review.</li>
            <li><strong>Audit Logging:</strong> All email replacements and rollback events are immutably recorded in the institutional security audit trail.</li>
          </ul>
        </div>
      ),
    },
    {
      id: 8,
      slug: 'event-registration-and-participation',
      title: '8. Event Registration and Participation',
      content: (
        <div className="space-y-3">
          <p>
            Event registration represents a firm commitment to attend. Capacity limits, registration deadlines, and slot quotas are strictly enforced by the platform database engine.
          </p>
          <p>
            Students must verify competition schedules prior to registration. Registering for concurrent sub-events occurring at overlapping times is done at the student's own risk; the institution is not obligated to accommodate scheduling clashes.
          </p>
        </div>
      ),
    },
    {
      id: 9,
      slug: 'sub-event-registration-and-teams',
      title: '9. Sub-Event Registration and Team Participation',
      content: (
        <div className="space-y-3">
          <p>
            Competitions may be classified as Individual or Team events. For team events, the registering student acts as Team Leader and assumes responsibility for submitting accurate roll numbers, names, and contact details for all team members.
          </p>
          <p>
            All designated team members must be enrolled students eligible for the competition. Unauthorized substitution of team members after registration deadlines without coordinator approval is strictly prohibited.
          </p>
        </div>
      ),
    },
    {
      id: 10,
      slug: 'payments-and-refunds',
      title: '10. Payments, Refunds, and Payment-Proof Handling',
      content: (
        <div className="space-y-3">
          <p>
            Registration fees, where applicable, must be remitted via approved institutional channels (UPI transaction or designated Cash on Desk payment booths).
          </p>
          <p>
            For UPI transactions, students must input their valid 12-digit UPI Reference/UTR number and upload a clear screenshot of the transaction receipt. Uploading forged, altered, reused, or fictitious transaction proofs constitutes criminal fraud and results in immediate disqualification and disciplinary action.
          </p>
          <p>
            Except where an event is cancelled by the institution without rescheduling, registration fees are non-refundable once approved.
          </p>
        </div>
      ),
    },
    {
      id: 11,
      slug: 'attendance-and-qr-verification',
      title: '11. Attendance and QR-Based Verification',
      content: (
        <div className="space-y-3">
          <p>
            Physical presence at campus venues is authenticated through encrypted digital QR passes. Coordinators scan candidate QR passes using the Coordinator Portal to record live timestamps in the attendance database.
          </p>
          <p>
            Sharing QR passes with non-registered individuals or attempting proxy check-in will trigger immediate disqualification of both parties. Physical attendance verification is an absolute prerequisite for digital certificate generation.
          </p>
        </div>
      ),
    },
    {
      id: 12,
      slug: 'certificates-and-result-declarations',
      title: '12. Certificates and Result Declarations',
      content: (
        <div className="space-y-3">
          <p>
            Digital Certificates of Participation, Merit, and Winner/Runner-up recognition are digitally rendered with a unique verification code (`verify_code`) and institutional seal.
          </p>
          <p>
            Certificates can be publicly validated worldwide via the KITS-EOS Public Certificate Verification Hub (`/verify/:code`). The institution reserves the right to cancel or revoke any certificate found to have been obtained through fraud, impersonation, or academic dishonesty.
          </p>
        </div>
      ),
    },
    {
      id: 13,
      slug: 'assessments-and-examination-integrity',
      title: '13. Assessments and Examination Integrity',
      content: (
        <div className="space-y-3">
          <p>
            Computer-based examinations, competitive quizzes, and skill assessments administered through the KITS-EOS Assessment Cockpit are governed by strict academic honor codes.
          </p>
          <p>
            Candidates must complete assessments independently without external assistance, unauthorized reference materials, generative AI tools, or peer collaboration. Active assessment cockpits require fullscreen viewport mode and monitor tab switching, window blurring, and session telemetry.
          </p>
        </div>
      ),
    },
    {
      id: 14,
      slug: 'assessment-attempts-scoring',
      title: '14. Assessment Attempts, Submissions, and Scoring',
      content: (
        <div className="space-y-3">
          <p>
            Each candidate is granted authorized assessment attempts in accordance with the published test settings. Client-side state is periodically synchronized to server storage to safeguard against transient network interruptions.
          </p>
          <p>
            Evaluation is executed server-side via authoritative PostgreSQL routines using configured question points, negative marking deductions (where active), and mathematical speed bonuses calculated from elapsed completion seconds. Official answer keys and scoring rubrics are protected by database Row-Level Security and are never accessible to client viewports during active test windows.
          </p>
        </div>
      ),
    },
    {
      id: 15,
      slug: 'live-leaderboards-and-rankings',
      title: '15. Live Leaderboards and Rankings',
      content: (
        <div className="space-y-3">
          <p>
            Assessments configured for competitive gamification may feature real-time live leaderboards displaying candidate rankings, scores, and completion metrics.
          </p>
          <p>
            Ties in score are automatically resolved using authoritative tie-breaking criteria (e.g., fastest submission duration or accuracy percentage). Official ranking declarations published by organizing coordinators represent final institutional determinations.
          </p>
        </div>
      ),
    },
    {
      id: 16,
      slug: 'feedback-and-complaints',
      title: '16. Feedback and Complaints Governance',
      content: (
        <div className="space-y-3">
          <p>
            KITS-EOS provides dedicated channels for genuine student feedback and structured complaints. Feedback must be constructive, professional, and free from defamatory, profane, or abusive language.
          </p>
          <p>
            Complaints submitted through the portal are logged with unique tracking IDs, categorized, and assigned to administrative reviewers for formal resolution. Frivolous or malicious grievances filed to disrupt operations are subject to administrative dismissal.
          </p>
        </div>
      ),
    },
    {
      id: 17,
      slug: 'acceptable-use',
      title: '17. Acceptable Use of KITS-EOS',
      content: (
        <div className="space-y-3">
          <p>
            KITS-EOS is made available exclusively for official educational, collegiate competition, and academic administrative purposes. Users must exercise due care, maintain ethical decorum, and use network bandwidth responsibly.
          </p>
        </div>
      ),
    },
    {
      id: 18,
      slug: 'prohibited-activities-and-misuse',
      title: '18. Prohibited Activities and Platform Misuse',
      content: (
        <div className="space-y-3">
          <p>The following activities are strictly prohibited and constitute severe violations of institutional policy:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Attempting to bypass, probe, or tamper with Row-Level Security (RLS) policies, authentication endpoints, or database RPCs.</li>
            <li>Conducting unauthorized automated scraping, crawling, or vulnerability scanning against KITS-EOS servers.</li>
            <li>Uploading malicious files, web shells, malware, or oversized payloads to storage buckets.</li>
            <li>Interfering with other candidates' assessment sessions or spoofing attendance QR codes.</li>
            <li>Using automated scripts to reserve event slots or submit rapid-fire assessment responses.</li>
          </ul>
        </div>
      ),
    },
    {
      id: 19,
      slug: 'administrative-authority',
      title: '19. Administrative Authority and Institutional Decisions',
      content: (
        <div className="space-y-3">
          <p>
            The Central Event Operations Cell, Department Heads, and the Campus Disciplinary Committee retain authoritative jurisdiction over all event schedules, scoring reviews, candidate eligibility determinations, and disciplinary investigations.
          </p>
          <p>
            The institution reserves the right to postpone, cancel, reschedule, or reformat any competition or examination when required by academic scheduling constraints, unforeseen emergencies, or technical necessities.
          </p>
        </div>
      ),
    },
    {
      id: 20,
      slug: 'suspension-and-termination',
      title: '20. Suspension, Restriction, and Account Termination',
      content: (
        <div className="space-y-3">
          <p>
            Accounts found in violation of these Terms are subject to immediate administrative suspension. Suspended students may submit a formal unsuspension appeal through the portal explaining mitigating circumstances for review by administrators.
          </p>
          <p>
            Students may voluntarily initiate account deactivation from their profile. Deactivated accounts enter a 15-day recovery grace period during which the student can restore their account by logging in. After 15 days, non-accredited personal data is permanently queued for deletion.
          </p>
        </div>
      ),
    },
    {
      id: 21,
      slug: 'data-accuracy-and-record-management',
      title: '21. Data Accuracy and Record Management',
      content: (
        <div className="space-y-3">
          <p>
            The institution maintains student participation records in accordance with NAAC, NBA, and statutory university accreditation standards. Once published, official event scorecards, winner rosters, and certificate verification records form part of the permanent institutional archive.
          </p>
        </div>
      ),
    },
    {
      id: 22,
      slug: 'intellectual-property',
      title: '22. Intellectual Property and Platform Content',
      content: (
        <div className="space-y-3">
          <p>
            The KITS-EOS platform, including its software architecture, database schemas, visual branding, graphics, UI components, institutional emblems, and assessment question banks, is the exclusive intellectual property of KITS Akshar Institute of Technology and its developers.
          </p>
          <p>
            Students retain ownership of original project abstracts and competition papers submitted through the portal, but grant the institution a royalty-free license to archive and display such works for educational evaluation and accreditation reporting.
          </p>
        </div>
      ),
    },
    {
      id: 23,
      slug: 'third-party-services',
      title: '23. Third-Party Services and Integrations',
      content: (
        <div className="space-y-3">
          <p>
            KITS-EOS leverages trusted infrastructure providers, including Supabase (PostgreSQL hosting, storage, and authentication engines) and institutional DNS/CDN services. Remittance of UPI payments is executed directly through third-party banking and UPI apps (e.g., BHIM, PhonePe, Google Pay, Paytm) governed by their respective terms.
          </p>
        </div>
      ),
    },
    {
      id: 24,
      slug: 'platform-availability-limitations',
      title: '24. Platform Availability and Technical Limitations',
      content: (
        <div className="space-y-3">
          <p>
            While KITS-EOS is designed for high-availability performance with local client draft resilience and automatic reconnect logic, the platform is provided on an "as-is" and "as-available" institutional basis.
          </p>
          <p>
            The institution is not liable for assessment interruptions arising from client hardware failure, client-side browser crashes, third-party internet service provider disruptions, or local mobile network drops.
          </p>
        </div>
      ),
    },
    {
      id: 25,
      slug: 'limitation-of-liability',
      title: '25. Limitation of Liability',
      content: (
        <div className="space-y-3">
          <p>
            To the maximum extent permissible under applicable Indian law, KITS Akshar Institute of Technology, its trustees, faculty, officers, and technical developers shall not be liable for any indirect, incidental, special, consequential, or punitive damages arising out of or related to your use of, or inability to use, KITS-EOS.
          </p>
        </div>
      ),
    },
    {
      id: 26,
      slug: 'changes-to-terms',
      title: '26. Changes to these Terms & Conditions',
      content: (
        <div className="space-y-3">
          <p>
            The institution reserves the right to update or modify these Terms as institutional requirements evolve. This release represents <strong>Version 4.0</strong>.
          </p>
          <p>
            Material revisions will be announced via the student portal banner. Continued use of KITS-EOS following the effective date of an institutional revision constitutes acceptance of the modified Terms. Historical versions and acceptance timestamps are preserved in database audit logs.
          </p>
        </div>
      ),
    },
    {
      id: 27,
      slug: 'governing-law-and-dispute-resolution',
      title: '27. Governing Law and Dispute Resolution',
      content: (
        <div className="space-y-3">
          <p>
            These Terms are governed by and construed in accordance with the laws of the Republic of India and applicable educational regulations of the State of Andhra Pradesh.
          </p>
          <p>
            Any dispute, controversy, or claim arising out of or relating to these Terms or event participation shall first be submitted to the internal Grievance Redressal Committee of KITS Akshar Institute of Technology for amicable resolution. Subject to exhaustion of internal remedies, courts of competent jurisdiction in Guntur, Andhra Pradesh, India hold exclusive jurisdiction.
          </p>
        </div>
      ),
    },
    {
      id: 28,
      slug: 'institutional-contact',
      title: '28. Institutional Contact and Grievance Information',
      content: (
        <div className="space-y-3">
          <p>
            For inquiries regarding these Terms, competition regulations, or technical matters, contact the institutional operations desk:
          </p>
          <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 text-xs space-y-1 text-gray-700">
            <p className="font-bold text-gray-900">KITS-EOS Central Event Operations Cell</p>
            <p>KITS Akshar Institute of Technology (Autonomous)</p>
            <p>Administered by: Krishnasai Educational Society (Reg. No: 487/2007)</p>
            <p>Campus: Guntur, Andhra Pradesh, India</p>
            <p>Official Online Channel: KITS-EOS In-App Grievance Ticket System (`/complaints` and `/profile`)</p>
          </div>
        </div>
      ),
    },
  ], []);

  const filteredSections = useMemo(() => {
    if (!searchQuery.trim()) return sections;
    const q = searchQuery.toLowerCase();
    return sections.filter(
      (s) => s.title.toLowerCase().includes(q) || s.slug.includes(q)
    );
  }, [sections, searchQuery]);

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-16 font-sans">
      {/* Header Banner */}
      <div className="bg-white rounded-3xl border border-gray-200 p-6 sm:p-10 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-black bg-red-50 text-kits-red border border-red-100 self-start">
            <FileText className="h-3.5 w-3.5" />
            <span>Institutional Legal & Operational Regulations</span>
          </div>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={downloading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-kits-red hover:bg-[#A60D26] text-white text-xs font-bold transition shadow-2xs disabled:opacity-50 cursor-pointer self-start sm:self-auto shrink-0"
            title="Download Official KITS-EOS Terms & Conditions (PDF)"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{downloading ? 'Generating PDF...' : 'Download Official PDF (v4.0)'}</span>
          </button>
        </div>

        <h1 className="text-2xl sm:text-4xl font-black text-gray-900 tracking-tight">
          Terms & <span className="text-kits-red">Conditions</span>
        </h1>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs text-gray-500 font-medium">
          <span className="font-semibold text-gray-700">{INSTITUTIONAL_LEGAL_DISCLAIMER.institution}</span>
          <span>•</span>
          <span className="font-mono font-bold text-kits-red bg-red-50 border border-red-100 px-2 py-0.5 rounded">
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

      {/* Main Layout: Table of Contents & Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Sticky Table of Contents (Desktop) */}
        <div className="hidden lg:block lg:col-span-4 space-y-4">
          <div className="bg-white rounded-3xl border border-gray-200 p-5 shadow-2xs sticky top-24 max-h-[calc(100vh-8rem)] overflow-y-auto space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100">
              <span className="text-xs font-black uppercase tracking-wider text-gray-900 flex items-center gap-1.5">
                <BookOpen className="h-3.5 w-3.5 text-kits-red" />
                <span>Table of Contents ({sections.length})</span>
              </span>
            </div>

            <div className="relative">
              <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter sections..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-gray-200 rounded-xl focus:ring-1 focus:ring-kits-red focus:border-kits-red"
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
                      ? 'bg-red-50 text-kits-red font-bold'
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
                to="/privacy"
                className="flex items-center justify-between text-kits-blue font-bold hover:underline"
              >
                <span>View Privacy Policy (v4.0)</span>
                <ExternalLink className="h-3 w-3" />
              </Link>
              <Link
                to="/privacy?tab=notice"
                className="flex items-center justify-between text-gray-600 font-medium hover:text-gray-900"
              >
                <span>Read Student Privacy Notice</span>
                <ExternalLink className="h-3 w-3" />
              </Link>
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
                <span className="h-6 w-6 rounded-lg bg-red-50 text-kits-red flex items-center justify-center text-xs font-bold shrink-0">
                  {sec.id}
                </span>
                <span>{sec.title.replace(/^\d+\.\s*/, '')}</span>
              </h2>
              {sec.content}
            </section>
          ))}

          {filteredSections.length === 0 && (
            <div className="py-12 text-center text-gray-400 text-xs">
              No sections match your search filter "{searchQuery}".
            </div>
          )}

          {/* Bottom Footer Callout */}
          <div className="border-t border-gray-200 pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-gray-500">
            <div>
              <p className="font-bold text-gray-800">KITS-EOS Version 4.0 Legal Governance</p>
              <p className="text-[11px] text-gray-400">Preserved in institutional non-repudiation audit archive.</p>
            </div>
            <div className="flex items-center gap-3">
              <Link to="/privacy" className="font-bold text-kits-blue hover:underline">
                Privacy Policy
              </Link>
              <span>•</span>
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="font-bold text-kits-red hover:underline cursor-pointer"
              >
                Download PDF
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
