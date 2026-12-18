/**
 * Institutional Legal Document PDF Generation Engine
 * Generates downloadable, publication-grade PDFs for KITS-AKSHAR-EOS:
 *  1. Privacy Notice & Cookie Policy
 *  2. Terms & Conditions of Service
 *
 * Designed with authentic KITS Akshar Institute of Technology branding,
 * institutional typography, vector layout, running headers, and multi-page pagination.
 */

interface DocumentSection {
  title: string;
  subsections?: { title: string; content: string }[];
  paragraphs?: string[];
  callout?: { title: string; content: string; type?: 'info' | 'warning' | 'notice' };
}

interface LegalDocConfig {
  docTitle: string;
  subtitle: string;
  version: string;
  effectiveDate: string;
  filename: string;
  sections: DocumentSection[];
}

async function loadLogoDataUrl(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width || 120;
        canvas.height = img.naturalHeight || img.height || 120;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
        } else {
          resolve(null);
        }
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = '/college_logo.png';
  });
}

export async function generateLegalDocumentPdf(config: LegalDocConfig): Promise<void> {
  const { jsPDF } = await import('jspdf');

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const leftMargin = 18;
  const rightMargin = 18;
  const topMargin = 26;
  const bottomMargin = 22;
  const contentWidth = pageWidth - leftMargin - rightMargin;

  const logoDataUrl = await loadLogoDataUrl();

  let currentY = topMargin;

  const checkPageBreak = (neededHeight: number) => {
    if (currentY + neededHeight > pageHeight - bottomMargin) {
      pdf.addPage();
      currentY = topMargin;
    }
  };

  // ==========================================
  // FIRST PAGE INSTITUTIONAL HEADER
  // ==========================================
  if (logoDataUrl) {
    try {
      pdf.addImage(logoDataUrl, 'PNG', leftMargin, currentY, 18, 18, undefined, 'FAST');
    } catch {
      // Fallback without image
    }
  }

  const headerTextX = logoDataUrl ? leftMargin + 22 : leftMargin;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.setTextColor(0, 40, 85); // KITS Navy (#002855)
  pdf.text('KITS AKSHAR INSTITUTE OF TECHNOLOGY', headerTextX, currentY + 5);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(200, 16, 46); // KITS Red (#C8102E)
  pdf.text('KITS-EOS • EVENT OPERATIONS & ASSESSMENT SYSTEM', headerTextX, currentY + 10);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(100, 110, 120);
  pdf.text('Accredited Institutional Operational Framework • Academic Year 2026 - 2027', headerTextX, currentY + 14.5);

  currentY += 22;

  // Header separator bar
  pdf.setDrawColor(200, 16, 46);
  pdf.setLineWidth(0.8);
  pdf.line(leftMargin, currentY, pageWidth - rightMargin, currentY);

  pdf.setDrawColor(0, 40, 85);
  pdf.setLineWidth(0.3);
  pdf.line(leftMargin, currentY + 1.2, pageWidth - rightMargin, currentY + 1.2);

  currentY += 8;

  // Document Title Banner
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(226, 232, 240);
  pdf.roundedRect(leftMargin, currentY, contentWidth, 20, 2, 2, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.setTextColor(15, 23, 42);
  pdf.text(config.docTitle, leftMargin + 4, currentY + 7);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(71, 85, 105);
  pdf.text(`${config.subtitle} • Version ${config.version} • Effective: ${config.effectiveDate}`, leftMargin + 4, currentY + 13);

  currentY += 26;

  // Notice about legal approval
  pdf.setFillColor(254, 242, 242);
  pdf.setDrawColor(254, 202, 202);
  pdf.roundedRect(leftMargin, currentY, contentWidth, 12, 1.5, 1.5, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.5);
  pdf.setTextColor(153, 27, 27);
  pdf.text('INSTITUTIONAL NOTICE & REGULATORY SCOPE:', leftMargin + 3, currentY + 4.5);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7);
  const noticeLines = pdf.splitTextToSize(
    'This document reflects current technical and operational implementations of the KITS-AKSHAR-EOS platform for the 2026 - 2027 academic year. Formal institutional legal approval remains subject to authorized college authorities.',
    contentWidth - 6
  );
  pdf.text(noticeLines, leftMargin + 3, currentY + 8);

  currentY += 17;

  // ==========================================
  // DOCUMENT SECTIONS
  // ==========================================
  config.sections.forEach((section, sIdx) => {
    // Section Header
    checkPageBreak(14);

    pdf.setFillColor(241, 245, 249);
    pdf.setDrawColor(203, 213, 225);
    pdf.roundedRect(leftMargin, currentY, contentWidth, 7, 1, 1, 'FD');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(0, 40, 85);
    pdf.text(`${sIdx + 1}. ${section.title}`, leftMargin + 3, currentY + 5);

    currentY += 10;

    // Paragraphs
    if (section.paragraphs) {
      section.paragraphs.forEach((pText) => {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8);
        pdf.setTextColor(30, 41, 59);
        const lines = pdf.splitTextToSize(pText, contentWidth);
        const needed = lines.length * 3.8 + 2;
        checkPageBreak(needed);
        pdf.text(lines, leftMargin, currentY);
        currentY += needed;
      });
    }

    // Subsections
    if (section.subsections) {
      section.subsections.forEach((sub) => {
        checkPageBreak(12);

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.5);
        pdf.setTextColor(15, 23, 42);
        pdf.text(sub.title, leftMargin + 2, currentY);
        currentY += 4.5;

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.8);
        pdf.setTextColor(51, 65, 85);
        const subLines = pdf.splitTextToSize(sub.content, contentWidth - 4);
        const needed = subLines.length * 3.6 + 3;
        checkPageBreak(needed);
        pdf.text(subLines, leftMargin + 2, currentY);
        currentY += needed;
      });
    }

    // Callout Box
    if (section.callout) {
      const calloutTitle = section.callout.title;
      const calloutText = section.callout.content;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7.5);
      const calloutLines = pdf.splitTextToSize(calloutText, contentWidth - 8);
      const calloutHeight = calloutLines.length * 3.5 + 9;

      checkPageBreak(calloutHeight + 3);

      if (section.callout.type === 'warning') {
        pdf.setFillColor(254, 242, 242);
        pdf.setDrawColor(252, 165, 165);
        pdf.setTextColor(153, 27, 27);
      } else {
        pdf.setFillColor(239, 246, 255);
        pdf.setDrawColor(191, 219, 254);
        pdf.setTextColor(30, 58, 138);
      }

      pdf.roundedRect(leftMargin, currentY, contentWidth, calloutHeight, 1.5, 1.5, 'FD');

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      pdf.text(calloutTitle, leftMargin + 4, currentY + 5);

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7.2);
      pdf.text(calloutLines, leftMargin + 4, currentY + 9);

      currentY += calloutHeight + 4;
    }

    currentY += 3;
  });

  // ==========================================
  // MULTI-PAGE RUNNING HEADERS & FOOTERS
  // ==========================================
  const totalPages = (pdf.internal as any).getNumberOfPages();

  for (let i = 1; i <= totalPages; i++) {
    pdf.setPage(i);

    // Running Header (Pages 2+)
    if (i > 1) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7);
      pdf.setTextColor(0, 40, 85);
      pdf.text('KITS AKSHAR INSTITUTE OF TECHNOLOGY • KITS-EOS OFFICIAL DOCUMENTATION', leftMargin, 12);

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.5);
      pdf.setTextColor(100, 116, 139);
      pdf.text(config.docTitle, pageWidth - rightMargin, 12, { align: 'right' });

      pdf.setDrawColor(226, 232, 240);
      pdf.setLineWidth(0.3);
      pdf.line(leftMargin, 14, pageWidth - rightMargin, 14);
    }

    // Running Footer (All Pages)
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.3);
    pdf.line(leftMargin, pageHeight - 14, pageWidth - rightMargin, pageHeight - 14);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      'KITS-AKSHAR-EOS v4.0 • Institutional Data Governance & Legal Regulations',
      leftMargin,
      pageHeight - 9
    );

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7);
    pdf.setTextColor(71, 85, 105);
    pdf.text(`Page ${i} of ${totalPages}`, pageWidth - rightMargin, pageHeight - 9, { align: 'right' });
  }

  pdf.save(config.filename);
}

/**
 * Downloads the official KITS-AKSHAR-EOS Privacy Policy & Transparency Notice PDF (Version 4.0)
 */
export async function downloadPrivacyPolicyPdf(): Promise<void> {
  const config: LegalDocConfig = {
    docTitle: 'KITS-AKSHAR-EOS Institutional Privacy Policy',
    subtitle: 'Data Governance, Student Rights & Cloud Storage Architecture (Version 4.0)',
    version: '4.0',
    effectiveDate: 'November 2026 (Version 4.0 Release — Academic Year 2026–2027)',
    filename: 'KITS_Akshar_EOS_Privacy_Policy_v4.0.pdf',
    sections: [
      {
        title: 'Institutional Governance Framework & Scope',
        paragraphs: [
          'This Privacy Policy governs the processing of personal data within KITS-EOS, operated by KITS Akshar Institute of Technology (Autonomous), run by Krishnasai Educational Society (Reg. No: 487/2007), Guntur, Andhra Pradesh. KITS-EOS administers campus event registrations, contactless QR check-ins, computer-based assessments, result declarations, and verified digital credentials.',
          'Our data practices are governed in substantive alignment with India\'s Digital Personal Data Protection Act, 2023 (DPDPA 2023) and statutory university regulations. We collect and process only the minimal personal information strictly necessary for legitimate collegiate administration.',
        ],
        callout: {
          title: 'Institutional Governance & Approval Notice',
          content: 'Prepared for the Version 4.0 release in substantive alignment with actual KITS-EOS platform operations. Subject to formal review and adoption by the authorized institutional legal representative of KITS Akshar Institute of Technology.',
          type: 'notice',
        },
      },
      {
        title: 'Categories of Personal Data We Process',
        paragraphs: [
          'KITS-EOS collects and maintains specific data categories required to deliver campus operations and verify academic credentials:',
        ],
        subsections: [
          {
            title: 'A. Student Profile & Academic Identity',
            content: 'Full Legal Name, Official College Roll Number, Academic Department, Section, Year of Study (Years 1–4), College / Host Institution Name, registered Email Address, 10-digit Indian Mobile Number, and authentication identifiers.',
          },
          {
            title: 'B. Event Registrations & Team Rosters',
            content: 'Records of registered events, sub-events, participation format (Solo or Team), Team Name, Team Leader identity, and teammate rosters (names, roll numbers, departments, years, colleges, and contact numbers).',
          },
          {
            title: 'C. Payment Proof Records (UPI & Cash-on-Desk)',
            content: 'Applicable fee amount, selected payment mode (UPI or Cash-on-Desk), transaction reference UTR number, uploaded payment proof screenshot, payment status, and coordinator verification timestamp. KITS-EOS does not collect or store credit/debit card numbers, CVVs, or bank netbanking passwords.',
          },
          {
            title: 'D. Attendance & Physical Venue Check-In Telemetry',
            content: 'Dynamic QR pass tokens, physical venue check-in timestamps, and coordinator attendance verification marks. Processed strictly to prevent proxy entries and establish certificate eligibility.',
          },
          {
            title: 'E. Assessment Telemetry, Question Responses & Scoring',
            content: 'Examination start and submission timestamps, answered question responses, auto-scored marks, speed bonus calculations, browser violation alerts (tab switches, window blur events), and post-closing solutions review status. Answer keys and explanations remain confidential under Row-Level Security during active test windows.',
          },
          {
            title: 'F. Digital Certificates & Public Credential Records',
            content: 'System-generated Participation and Merit certificates containing recipient name, roll number, department, academic year, college, event name, unique Certificate ID (verify_code), issue date, and institutional signatory names.',
          },
          {
            title: 'G. Feedback & In-App Grievance Information',
            content: 'Qualitative star ratings, written event feedback, categorized grievance tickets, and administrator resolution audit records.',
          },
        ],
      },
      {
        title: 'Role-Based Access Control (RBAC) & Security Architecture',
        paragraphs: [
          'Access to personal data is strictly segregated via PostgreSQL Row-Level Security (RLS) policies and Role-Based Access Control:',
          '• Students: View-only access to own profile, registrations, attendance records, certificates, and assessment performance reports.',
          '• Coordinators: Restricted to registered participants in assigned events for check-ins, score entry, and paper evaluation.',
          '• System Administrators: Full institutional oversight, privacy request resolution, overall result publishing, and security audit log inspection.',
          '• Technical Service Providers: Cloud infrastructure hosting (Supabase) under strict data protection agreements. KITS-EOS strictly does not sell, rent, lease, or monetize student data.',
        ],
      },
      {
        title: 'Data Retention, Archival & Account Deactivation Governance',
        paragraphs: [
          'KITS-EOS clearly distinguishes between operational states, archival requirements, and permanent deletion:',
          '• Voluntary Account Deactivation: Students may deactivate their accounts from their profile. Deactivated accounts enter a 15-day recovery grace period. If unrecovered after 15 days, non-accredited personal data is queued for permanent deletion.',
          '• Institutional Accreditation Retention: Official winner rosters, attendance logs, and verified certificate records are retained as part of the permanent institutional archive required for NAAC, NBA, and statutory accreditation inspections.',
          '• Retention Schedule Notice: Specific multi-year retention schedules beyond statutory academic requirements are subject to institutional review and approval by campus leadership.',
        ],
      },
      {
        title: 'Account Replacement and Identity Continuity',
        paragraphs: [
          'The in-app Account Email Replacement workflow preserves privacy and data continuity:',
          'By executing email swaps in an atomic server-side transaction without external email verification links, student data remains within the institutional boundary. The student\'s permanent ID (user_id), roll number, competition history, and attendance records remain uninterrupted.',
        ],
      },
      {
        title: 'Student Data Rights & Grievance Redressal',
        paragraphs: [
          'In alignment with Section 11, 12, and 13 of the Digital Personal Data Protection Act, 2023, students enjoy recognized data rights:',
          '• Right to Access: View personal profiles, participation history, attendance marks, and certificates at any time.',
          '• Right to Data Portability: Download a verified JSON export of personal data from the Student Profile.',
          '• Right to Correction: Submit data correction requests through the In-App Privacy Request Desk.',
          '• Right to Grievance Redressal: Inquiries are submitted via the portal to the KITS-EOS Data Governance Desk at KITS Akshar Institute of Technology, Guntur.',
        ],
      },
    ],
  };

  await generateLegalDocumentPdf(config);
}

/**
 * Downloads the official KITS-AKSHAR-EOS Terms & Conditions of Service PDF (Version 4.0)
 */
export async function downloadTermsAndConditionsPdf(): Promise<void> {
  const config: LegalDocConfig = {
    docTitle: 'KITS-AKSHAR-EOS Terms & Conditions of Service',
    subtitle: 'Institutional Regulations, Assessment Integrity & Acceptable Use Policy (Version 4.0)',
    version: '4.0',
    effectiveDate: 'November 2026 (Version 4.0 Release — Academic Year 2026–2027)',
    filename: 'KITS_Akshar_EOS_Terms_and_Conditions_v4.0.pdf',
    sections: [
      {
        title: 'Acceptance of Institutional Terms & Scope',
        paragraphs: [
          'By accessing, registering an account on, or participating in activities hosted on KITS-EOS (Event Operations System), you acknowledge that you have read, understood, and agreed to be bound by these Terms & Conditions, the KITS-EOS Privacy Policy (Version 4.0), and all specific operational guidelines published for individual campus events, technical symposia, and academic competitions.',
          'If you do not agree to these terms, you must refrain from registering for events or utilizing the KITS-EOS platform. In the event of an operational conflict between departmental competition instructions and these institutional terms, official institutional regulations prevail.',
        ],
        callout: {
          title: 'Institutional Governance & Approval Notice',
          content: 'Prepared for the Version 4.0 release in substantive alignment with actual KITS-EOS platform operations. Subject to formal review and adoption by the authorized institutional legal representative of KITS Akshar Institute of Technology.',
          type: 'notice',
        },
      },
      {
        title: 'Student Eligibility & Account Authenticity',
        paragraphs: [
          'Students registering on KITS-EOS must provide true, complete, and verifiable academic information, including Full Legal Name, Official College Roll Number, Academic Department, Section, Year of Study (Years 1–4), College / Host Institution Name, and an active Indian Mobile Number.',
        ],
        callout: {
          title: 'Strict Prohibition on Impersonation & Duplicate Accounts',
          content: 'Each student roll number is unique within KITS-EOS to preserve academic identity. Impersonation, registering with fraudulent or borrowed roll numbers, creating duplicate accounts, or falsifying departmental affiliation is strictly prohibited. Violations result in immediate account suspension, competition disqualification, and referral to the college disciplinary committee.',
          type: 'warning',
        },
      },
      {
        title: 'Account Credentials, Security & 15-Minute Session Expiry',
        paragraphs: [
          'Students are responsible for maintaining the confidentiality of their portal login credentials and for all activities conducted under their account. Sharing passwords, transferring account credentials, or allowing unauthorized third parties to register on your behalf is strictly prohibited.',
          'To protect student sessions against unattended campus terminal hijacking, KITS-EOS implements an active 15-minute sliding session inactivity lifecycle. When inactivity is detected, an on-screen warning countdown is triggered, followed by automatic session expiration and local storage cleansing.',
        ],
      },
      {
        title: 'Account Replacement and Email Changes (In-App Workflow)',
        paragraphs: [
          'KITS-EOS provides a controlled, secure in-app email replacement workflow: students submit a request with reason and terms agreement; administrators review and approve/reject; students confirm inside the portal by re-entering the approved address; no external links or OTPs are required; the permanent student ID, roll number, and academic records remain untouched; students can switch back to their previous email at any time; all operations are logged in audit history.',
        ],
      },
      {
        title: 'Event Registration, Quotas & Team Rules',
        paragraphs: [
          'Registration for events constitutes a firm commitment to participate. Individual registrations are strictly non-transferable. Team leaders assume responsibility for entering accurate roll numbers for all team members. All team members must be enrolled students in good standing.',
        ],
      },
      {
        title: 'Fee Payments, Verification & Refund Policy',
        paragraphs: [
          'For paid events: payments are accepted via UPI reference (UTR entry + screenshot proof upload) or Cash-on-Desk at designated counters. Uploading forged or reused transaction proofs constitutes criminal fraud resulting in disqualification and disciplinary action. Event registration fees are strictly non-refundable once approved.',
        ],
      },
      {
        title: 'QR Pass & Physical Venue Attendance Rules',
        paragraphs: [
          'Each registration generates an encrypted digital QR pass. Students must present their QR pass and physical college ID card at venue entrance desks. Attendance stamps recorded by coordinators are an absolute prerequisite for digital certificate generation.',
        ],
      },
      {
        title: 'Assessments, Examination Cockpit & Speed Bonus Scoring',
        paragraphs: [
          'Examinations administered through the KITS-EOS Assessment Cockpit are governed by strict honor codes: candidates must work independently without unauthorized tabs or external aids. Fullscreen and window focus monitoring are active. Scoring is calculated server-side based on question weights, negative marking deductions (where active), and mathematical speed bonuses.',
        ],
      },
      {
        title: 'Certificates, Public Verification & Disciplinary Sanctions',
        paragraphs: [
          'Certificates of Participation and Merit are issued with unique verification codes and can be publicly verified at /verify/:code. The institution reserves the right to cancel or revoke any certificate obtained through academic dishonesty.',
          'Disciplinary violations result in forfeiture of fees, test disqualification, certificate revocation, platform suspension, and reporting to the College Academic Disciplinary Council.',
        ],
      },
      {
        title: 'Governing Law, Dispute Resolution & Institutional Contact',
        paragraphs: [
          'These Terms are governed by the laws of India and applicable Andhra Pradesh educational regulations. Disputes are submitted first to the internal Grievance Redressal Committee of KITS Akshar Institute of Technology, Guntur. Official communications are conducted via the KITS-EOS In-App Grievance Ticket System.',
        ],
      },
    ],
  };

  await generateLegalDocumentPdf(config);
}
