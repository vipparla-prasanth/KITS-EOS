/**
 * KITS-EOS Institutional Policy Catalog — Version 4.0
 * Standardized legal and privacy documents metadata, version tracking, and publication governance.
 *
 * Applicable Institution: KITS Akshar Institute of Technology (Autonomous)
 * Operating Society: Krishnasai Educational Society (Reg. No: 487/2007)
 * Campus: Guntur, Andhra Pradesh, India
 */

export const LEGAL_VERSIONS = {
  TERMS_AND_CONDITIONS: '4.0',
  PRIVACY_POLICY: '4.0',
  PRIVACY_NOTICE: '4.0',
} as const;

export type PolicyDocumentType = 'TERMS_AND_CONDITIONS' | 'PRIVACY_POLICY' | 'PRIVACY_NOTICE';

export type PolicyPublicationStatus = 'PUBLISHED' | 'DRAFT_PENDING_APPROVAL' | 'ARCHIVED';

export interface PolicyMetadata {
  id: PolicyDocumentType;
  title: string;
  shortTitle: string;
  version: string;
  previousVersion: string;
  effectiveDate: string;
  lastUpdated: string;
  publicationStatus: PolicyPublicationStatus;
  approvalStatus: string;
  governingLaw: string;
  summary: string;
  sectionCount: number;
}

export const INSTITUTIONAL_POLICY_CATALOG: Record<PolicyDocumentType, PolicyMetadata> = {
  TERMS_AND_CONDITIONS: {
    id: 'TERMS_AND_CONDITIONS',
    title: 'Institutional Regulations & Terms of Service',
    shortTitle: 'Terms & Conditions',
    version: '4.0',
    previousVersion: '1.0',
    effectiveDate: 'Academic Year 2026–2027 (Version 4.0)',
    lastUpdated: 'November 2026',
    publicationStatus: 'DRAFT_PENDING_APPROVAL',
    approvalStatus: 'Prepared for Version 4.0 release; pending formal ratification by the authorized institutional legal representative.',
    governingLaw: 'Information Technology Act, 2000, UGC Regulations & Andhra Pradesh State Educational Guidelines',
    summary: 'Comprehensive 28-section institutional agreement governing student eligibility, event registration, QR-attendance verification, assessment cockpits, payment proof validation, and the in-app account replacement workflow.',
    sectionCount: 28,
  },
  PRIVACY_POLICY: {
    id: 'PRIVACY_POLICY',
    title: 'Institutional Privacy & Data Governance Policy',
    shortTitle: 'Privacy Policy',
    version: '4.0',
    previousVersion: '1.0',
    effectiveDate: 'Academic Year 2026–2027 (Version 4.0)',
    lastUpdated: 'November 2026',
    publicationStatus: 'DRAFT_PENDING_APPROVAL',
    approvalStatus: 'Prepared for Version 4.0 release; pending formal ratification by the authorized institutional legal representative.',
    governingLaw: 'Digital Personal Data Protection Act, 2023 (substantive alignment) & IT Act, 2000',
    summary: 'Complete 26-section institutional policy explaining data categories, role-based access segregation (Students, Coordinators, Admins), Supabase cloud hosting, NAAC retention mandates, and student data rights.',
    sectionCount: 26,
  },
  PRIVACY_NOTICE: {
    id: 'PRIVACY_NOTICE',
    title: 'Pre-Collection Privacy Notice & Transparency Summary',
    shortTitle: 'Privacy Notice',
    version: '4.0',
    previousVersion: '1.0',
    effectiveDate: 'Academic Year 2026–2027 (Version 4.0)',
    lastUpdated: 'November 2026',
    publicationStatus: 'DRAFT_PENDING_APPROVAL',
    approvalStatus: 'Prepared for Version 4.0 release; pending formal ratification by the authorized institutional legal representative.',
    governingLaw: 'Digital Personal Data Protection Act, 2023 (Section 5 pre-collection notice principles)',
    summary: 'Concise 11-point student-friendly explanation of why data is collected, how it is used, role access boundaries, and student privacy rights.',
    sectionCount: 11,
  },
};

export const INSTITUTIONAL_LEGAL_DISCLAIMER = {
  institution: 'KITS Akshar Institute of Technology (Autonomous)',
  society: 'Krishnasai Educational Society (Reg. No: 487/2007)',
  accreditation: "NAAC 'A' Grade Autonomous Institution",
  campus: 'Guntur, Andhra Pradesh, India',
  operationsCell: 'KITS-EOS Central Event Operations Cell',
  approvalNotice: 'These Version 4.0 documents reflect the authentic operational data practices of the KITS-EOS platform. Official legal ratification is pending review and adoption by the authorized institutional representative of KITS Akshar Institute of Technology.',
  grievanceNote: 'Designation of the official Data Protection Officer / Grievance Officer and dedicated institutional contact email is subject to final administrative notification by campus leadership. Student inquiries are actively governed through the KITS-EOS In-App Privacy & Grievance Request System.',
};
