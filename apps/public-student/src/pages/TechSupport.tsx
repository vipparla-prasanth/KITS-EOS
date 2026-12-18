import { useState } from 'react';
import {
  Mail,
  Phone,
  MapPin,
  ChevronDown,
  ChevronUp,
  Globe,
  ExternalLink,
  Code2,
  Clock,
  Building2,
  CheckCircle2,
  User,
  GraduationCap,
  Users
} from 'lucide-react';

interface TeamMember {
  id: string;
  name: string;
  role: string;
  workTag: string;
  isLead: boolean;
  phone: string;
  displayPhone: string;
  email: string;
  image: string;
  accentColor: 'red' | 'blue' | 'emerald';
  bio: string;
}

const EVALIX_DEV_TEAM: TeamMember[] = [
  {
    id: 'prasanth',
    name: 'Prasanth V',
    role: 'Team Lead & Full-Stack Developer',
    workTag: 'TEAM LEAD & FULL-STACK',
    isLead: true,
    phone: '+917013884363',
    displayPhone: '+91 70138 84363',
    email: 'prasanthv865@gmail.com',
    image: '/team/prasanth.jpg',
    accentColor: 'red',
    bio: 'Leads the architecture, full-stack development, technical direction, and deployment of KITS-EOS and EVALIX.'
  },
  {
    id: 'manoj',
    name: 'Manoj Hruthvik B',
    role: 'Core Developer',
    workTag: 'CORE DEVELOPER',
    isLead: false,
    phone: '+918019043388',
    displayPhone: '+91 80190 43388',
    email: 'hruthvikmanoj4608@gmail.com',
    image: '/team/manoj.jpg',
    accentColor: 'blue',
    bio: 'Contributes to core application development, frontend workflows, feature implementation, and platform improvements.'
  },
  {
    id: 'deepak',
    name: 'Sai Deepak A',
    role: 'Manual QA Tester',
    workTag: 'MANUAL QA TESTER',
    isLead: false,
    phone: '+919247231179',
    displayPhone: '+91 92472 31179',
    email: 'saideepak4408@gmail.com',
    image: '/team/deepak.jpg',
    accentColor: 'emerald',
    bio: 'Responsible for functional validation, manual testing, defect identification, and platform reliability checks.'
  }
];

interface FacultyMember {
  id: string;
  name: string;
  designations: string[];
  role: string;
  initials: string;
  biography: string;
  isLeadMentor?: boolean;
}

const FACULTY_MEMBERS: FacultyMember[] = [
  {
    id: 'sravan-kumar',
    name: 'Prof. J. N. V. Sravan Kumar',
    designations: ['Technical Advisor  &  Evalix  Technical Quiz Convener'],
    role: 'Faculty Mentor & Guidance',
    initials: 'JNV',
    isLeadMentor: true,
    biography:
      'Played a significant role in guiding the development and institutional implementation of KITS-EOS and EVALIX. His valuable suggestions, practical insights, and continued guidance helped shape essential platform features and align the system with real institutional assessment requirements. His trust in the student development team and support in enabling the necessary technical resources contributed significantly to the successful execution of large-scale institutional assessments.'
  },
  {
    id: 'bulli-babu',
    name: 'Dr. R Bulli Babu',
    designations: ['HOD, Department of AI & ML'],
    role: 'Faculty Advisor',
    initials: 'BB',
    isLeadMentor: false,
    biography:
      'First point of contact who approved and granted permission for campus testing and initial deployment.'
  }
];

interface StudentSupporter {
  id: string;
  name: string;
  role: string;
  initials: string;
  designation?: string;
  department: string;
  description: string;
  accent: string;
}

const STUDENT_SUPPORTERS: StudentSupporter[] = [
  {
    id: 'noor',
    name: 'Shaik Baba Mohiddin Noorulla',
    role: 'Quality Review & Campus Ambassador',
    designation: 'Senior Student — 3rd Year, AI & ML',
    initials: 'BN',
    department: 'LEAD Club Campus Ambassador',
    description: 'Identified platform issues, helped refine workflows, and encouraged live deployment.',
    accent: 'bg-blue-50 text-kits-blue border-blue-200'
  },
  {
    id: 'bhavani',
    name: 'N Bhavani Lakshmi',
    role: 'Senior Support',
    designation: 'Senior Student — 4th Year, Data Science',
    initials: 'BL',
    department: 'LEAD Club President',
    description: 'Senior student supporting the team through platform development and testing.',
    accent: 'bg-emerald-50 text-emerald-700 border-emerald-200'
  },
  {
    id: 'zabeena',
    name: 'Moghal Zabeena begum',
    role: 'Student Coordinator & Contributor',
    initials: 'ZB',
    department: 'C Programming Technical Quiz Coordination',
    description:
      'Supported the planning, student coordination, communication, and on-ground execution of the C Programming Technical Quiz conducted through EVALIX. Their contribution helped make the platform\'s first real-world institutional assessment implementation successful.',
    accent: 'bg-purple-50 text-purple-700 border-purple-200'
  },
  {
    id: 'lavanya',
    name: 'Annavarapu Lavanya ',
    role: 'Student Coordinator & Contributor',
    initials: 'AL',
    department: 'C Programming Technical Quiz - 2 Coordination',
    description:
      'Supported the planning, student coordination, communication, and on-ground execution of the C Programming Technical Quiz conducted through EVALIX. Their contribution helped make the platform\'s first real-world institutional assessment implementation successful.',
    accent: 'bg-red-50 text-kits-red border-red-200'
  },
  {
    id: 'siri',
    name: 'Vasireddy Siri',
    role: 'Student Coordinator & Contributor',
    initials: 'VS',
    department: 'C Programming Technical Quiz - 2 Coordination',
    description:
      'Supported the planning, student coordination, communication, and on-ground execution of the C Programming Technical Quiz conducted through EVALIX. Their contribution helped make the platform\'s first real-world institutional assessment implementation successful.',
    accent: 'bg-indigo-50 text-indigo-700 border-indigo-200'
  },
  {
    id: 'ramya',
    name: 'Ramya',
    role: 'Student Coordinator & Contributor',
    initials: 'RM',
    department: 'C Programming Technical Quiz Coordination',
    description:
      'Supported the planning, student coordination, communication, and on-ground execution of the C Programming Technical Quiz conducted through EVALIX. Their contribution helped make the platform\'s first real-world institutional assessment implementation successful.',
    accent: 'bg-amber-50 text-amber-700 border-amber-200'
  },
  {
    id: 'Sandhya',
    name: 'Mandru Sandhya',
    role: 'Student Coordinator & Contributor',
    initials: 'MS',
    department: 'C Programming Technical Quiz Coordination',
    description:
      'Supported the planning, student coordination, communication, and on-ground execution of the C Programming Technical Quiz conducted through EVALIX. Their contribution helped make the platform\'s first real-world institutional assessment implementation successful.',
    accent: 'bg-amber-50 text-amber-700 border-amber-200'
  },
  {
    id: 'rohitha',
    name: 'Rohitha',
    role: 'Student Coordinator & Contributor',
    initials: 'RH',
    department: 'C Programming Technical Quiz Coordination',
    description:
      'Supported the planning, student coordination, communication, and on-ground execution of the C Programming Technical Quiz conducted through EVALIX. Their contribution helped make the platform\'s first real-world institutional assessment implementation successful.',
    accent: 'bg-rose-50 text-rose-700 border-rose-200'
  }
];

export function TechSupport() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});

  const handleImageError = (id: string) => {
    setImgErrors((prev) => ({ ...prev, [id]: true }));
  };

  const faqs = [
    {
      question: 'What is the relationship between KITS-EOS and EVALIX?',
      answer: 'KITS-EOS is the comprehensive centralized Event Operations System of KITS Akshar Institute of Technology, handling event publishing, registrations, dynamic QR passes, physical venue attendance tracking, and verifiable certificates. EVALIX is the institutional computer-based assessment and evaluation engine integrated directly into KITS-EOS, powering online assessments, technical quizzes, and descriptive evaluations.'
    },
    {
      question: 'How do I take a computer-based assessment or technical quiz?',
      answer: 'Sign in to your student account and click [ Assessments ] (/assessments) in the navigation bar. Select any active assessment, review the duration, total questions, and passing mark, enter the secure assessment passkey provided by your coordinator, and begin. Your progress is continuously auto-saved.'
    },
    {
      question: 'Where can I explore official event photographs?',
      answer: 'Visit the public [ Gallery ] (/gallery) to browse photo collections from institutional symposiums, technical quizzes, cultural celebrations, and student award ceremonies. You can view high-resolution photography, filter by event, and enjoy full-screen interactive slideshows.'
    },
    {
      question: 'How do I create a student account and sign in?',
      answer: 'Click [ Sign In ] in the top navigation or visit /signup. Enter your Full Legal Name, official College Roll Number, Academic Department, Year of Study (1st to 4th Year), College Name, 10-digit Indian Mobile Number, registered Email Address, and a secure password. If you already have an account, enter your registered email and password on the Login page (/login).'
    },
    {
      question: 'I forgot my password. How do I reset it?',
      answer: 'On the Student Login page (/login), click [ Forgot Password? ] or navigate directly to /forgot-password. Enter your registered email address and submit. You will receive an official password-recovery email containing a secure reset link. Open the link to access the Reset Password page (/reset-password), enter a new password (minimum 6 characters), and submit. You can then immediately log in with your updated credentials.'
    },
    {
      question: 'What should I do if I see "Duplicate Roll Number" during signup?',
      answer: 'Each student roll number is unique within KITS-EOS to preserve academic identity. If you receive an alert that your roll number is already registered, an account already exists for you. Return to the Login page and sign in with your email and password. If you cannot remember your password, use the self-service [ Forgot Password? ] flow to reset your credentials.'
    },
    {
      question: 'How do I discover events and view competition details?',
      answer: 'Navigate to [ Events ] (/events) to browse all active, upcoming, and past flagship symposiums and fests. Select any flagship event to explore its categories and competition tracks. Opening a sub-event displays the complete competition guidelines, solo or team rules, team size thresholds, venue, prize pool, registration deadline, fee details, and coordinator contacts.'
    },
    {
      question: 'How do I register for a solo or team competition?',
      answer: 'Sign in to your student account, open the desired sub-event, and click [ Register Now ]. For solo events, your verified profile details are automatically populated. For team events, select "TEAM" mode, enter your Team Name, and add each teammate with their Name, Roll Number, Department, Year, College, and Phone number. KITS-EOS verifies team sizes against event rules and auto-saves your progress as a draft.'
    },
    {
      question: 'What payment modes are supported for paid events?',
      answer: 'For events with a registration fee, KITS-EOS provides two official payment workflows: (1) UPI Payment: Scan the official event UPI QR code with any UPI app, enter your 12-digit UTR/transaction reference ID, and upload a payment screenshot; or (2) Cash-on-Desk (COD): Complete your registration online and submit payment in cash directly at the on-campus registration desk before competition check-in.'
    },
    {
      question: 'Where can I find my QR Pass, 10-Digit Manual Token, and Digital ID Card?',
      answer: 'All your confirmed registrations are stored in the Student Portal under [ My Passes ] (/my-registrations) and [ Attendance ] (/attendance). You can view and download your high-resolution dynamic QR Pass, access your unique 10-digit manual token (e.g., KITS-EOS-XXX-XXXXXXXXXX), download an official Student Digital ID Card, or generate a printable Transaction Receipt.'
    },
    {
      question: 'Why is my participation certificate locked or not showing in my dashboard?',
      answer: 'To uphold institutional credential integrity, KITS-EOS participation certificates have two mandatory requirements: (1) You must have a confirmed physical attendance check-in recorded by an event coordinator, and (2) You must submit brief event feedback under [ Feedback ] (/feedback). Once both steps are completed, your certificate automatically unlocks in [ Certificates ] (/certificates).'
    },
    {
      question: 'Can employers or external evaluators verify a KITS-EOS certificate without logging in?',
      answer: 'Yes! Anyone can verify any official KITS-EOS certificate without needing an account. Simply visit the public [ Verify Certificate ] portal (/verify-certificate) and enter the Certificate ID printed on the document (or scan the verification QR code). The system checks the authoritative ledger and displays verified recipient and event credentials.'
    },
    {
      question: 'What should I do if I experience a technical issue or have a grievance?',
      answer: 'If you encounter any operational or evaluation issues, visit [ Help & Grievances ] (/complaints) to submit a formal ticket with your issue category and description. You can track ticket progress (Pending, In Review, Resolved) and view administrative responses directly in your portal. For immediate technical help, contact Team KEOS developers listed below.'
    }
  ];

  return (
    <div className="max-w-6xl mx-auto space-y-10 pb-16 font-sans">
      {/* =========================================================================
          PAGE HEADER: CLEAN & COMPACT (NO INTRODUCTORY PARAGRAPH)
          ========================================================================= */}
      <header className="bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-8 shadow-2xs relative overflow-hidden">
        <div className="absolute top-0 right-0 -mt-10 -mr-10 w-80 h-80 bg-gradient-to-br from-red-50/50 to-blue-50/30 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-3 py-0.5 rounded-full text-[11px] font-black bg-red-50 text-kits-red border border-red-100">
              <Users className="h-3 w-3" />
              <span>Platform Contributors & Guidance</span>
            </div>

            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-gray-900 tracking-tight">
              Meet the <span className="text-kits-red">Team</span>
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-gray-500">
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-gray-50 border border-gray-200/70">
              <CheckCircle2 className="h-3.5 w-3.5 text-kits-red" />
              <span className="font-bold text-gray-800">3 Developers</span>
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-gray-50 border border-gray-200/70">
              <GraduationCap className="h-3.5 w-3.5 text-kits-blue" />
              <span className="font-bold text-gray-800">2 Faculty Members</span>
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-gray-50 border border-gray-200/70">
              <Users className="h-3.5 w-3.5 text-amber-600" />
              <span className="font-bold text-gray-800">7 Student Supporters</span>
            </div>
          </div>
        </div>
      </header>

      {/* =========================================================================
          SECTION 1 (FIRST PRIORITY): EVALIX DEVELOPMENT TEAM
          ========================================================================= */}
      <section
        id="meet-the-team"
        className="bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-8 shadow-2xs space-y-6 scroll-mt-24 relative overflow-hidden"
      >
        {/* Backward-compatibility anchors */}
        <div id="team-keos" className="sr-only" aria-hidden="true" />

        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-gray-100 pb-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-red-50 text-kits-red border border-red-100">
              <Code2 className="h-3 w-3" />
              <span>Core Engineering</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
              EVALIX Development Team
            </h2>
            <p className="text-xs text-gray-500 font-medium">
              Core developers responsible for the architecture, development, and deployment of KITS-EOS and EVALIX.
            </p>
          </div>

          <div className="text-left sm:text-right shrink-0">
            <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 block">
              Priority Tier 1
            </span>
            <span className="text-xs font-bold text-gray-700">
              Platform Engineering
            </span>
          </div>
        </div>

        {/* 3 Developer Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
          {EVALIX_DEV_TEAM.map((member) => {
            const hasImgError = imgErrors[member.id];

            const accentStyles = {
              red: {
                card: 'border-2 border-red-200/90 shadow-2xs hover:border-kits-red hover:shadow-md ring-2 ring-red-50/80',
                topStrip: 'bg-kits-red h-1.5 w-full',
                tag: 'bg-red-50 text-kits-red border border-red-200/90 font-black',
                imgRing: 'border-2 border-kits-red/40 ring-2 ring-red-100',
                hoverName: 'group-hover:text-kits-red',
                iconHover: 'group-hover:bg-red-50 group-hover:text-kits-red',
                emailLink: 'text-kits-red hover:underline'
              },
              blue: {
                card: 'border border-gray-200 shadow-2xs hover:border-kits-blue hover:shadow-md',
                topStrip: 'bg-kits-blue h-1.5 w-full',
                tag: 'bg-blue-50 text-kits-blue border border-blue-200/90 font-bold',
                imgRing: 'border-2 border-kits-blue/30 ring-2 ring-blue-100',
                hoverName: 'group-hover:text-kits-blue',
                iconHover: 'group-hover:bg-blue-50 group-hover:text-kits-blue',
                emailLink: 'text-kits-blue hover:underline'
              },
              emerald: {
                card: 'border border-gray-200 shadow-2xs hover:border-emerald-600 hover:shadow-md',
                topStrip: 'bg-emerald-600 h-1.5 w-full',
                tag: 'bg-emerald-50 text-emerald-800 border border-emerald-200/90 font-bold',
                imgRing: 'border-2 border-emerald-600/30 ring-2 ring-emerald-100',
                hoverName: 'group-hover:text-emerald-700',
                iconHover: 'group-hover:bg-emerald-50 group-hover:text-emerald-700',
                emailLink: 'text-emerald-700 hover:underline'
              }
            }[member.accentColor];

            return (
              <div
                key={member.id}
                className={`bg-white rounded-2xl transition-all duration-200 flex flex-col justify-between h-full overflow-hidden group ${accentStyles.card}`}
              >
                <div className={accentStyles.topStrip} />

                <div className="p-5 space-y-4 flex-1 flex flex-col justify-between">
                  <div className="space-y-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="relative shrink-0">
                        {!hasImgError ? (
                          <img
                            src={member.image}
                            alt={`${member.name} - ${member.role}`}
                            onError={() => handleImageError(member.id)}
                            className={`h-20 w-20 rounded-2xl object-cover shadow-2xs transition-transform duration-200 group-hover:scale-[1.02] ${accentStyles.imgRing}`}
                            loading="eager"
                          />
                        ) : (
                          <div
                            className={`h-20 w-20 rounded-2xl flex items-center justify-center shadow-2xs ${member.accentColor === 'red'
                              ? 'bg-red-50 text-kits-red border border-red-200'
                              : member.accentColor === 'blue'
                                ? 'bg-blue-50 text-kits-blue border border-blue-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}
                          >
                            <User className="h-8 w-8" />
                          </div>
                        )}
                      </div>

                      <div className="text-right">
                        <span
                          className={`inline-flex items-center font-mono text-[10px] tracking-wider px-2 py-0.5 rounded-lg shadow-2xs ${accentStyles.tag}`}
                        >
                          {member.workTag}
                        </span>
                      </div>
                    </div>

                    <div>
                      <h3
                        className={`text-base font-black text-gray-900 tracking-tight transition ${accentStyles.hoverName}`}
                      >
                        {member.name}
                      </h3>
                      <p className="text-xs font-bold text-gray-500 mt-0.5">
                        {member.role}
                      </p>
                      <p className="text-xs text-gray-600 leading-relaxed font-normal mt-2">
                        {member.bio}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-gray-100 space-y-2 mt-auto">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 shrink-0">
                        <div
                          className={`p-1 rounded-md bg-gray-100 text-gray-600 shrink-0 transition ${accentStyles.iconHover}`}
                        >
                          <Phone className="h-3 w-3" />
                        </div>
                        <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider shrink-0">
                          Mobile
                        </span>
                      </div>
                      <a
                        href={`tel:${member.phone}`}
                        className="font-mono text-xs font-bold text-gray-900 hover:text-kits-blue transition truncate"
                      >
                        {member.displayPhone}
                      </a>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 shrink-0">
                        <div
                          className={`p-1 rounded-md bg-gray-100 text-gray-600 shrink-0 transition ${accentStyles.iconHover}`}
                        >
                          <Mail className="h-3 w-3" />
                        </div>
                        <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider shrink-0">
                          Email
                        </span>
                      </div>
                      <a
                        href={`mailto:${member.email}`}
                        className={`font-mono text-[11px] font-bold text-right break-all min-w-0 ${accentStyles.emailLink}`}
                        title={member.email}
                      >
                        {member.email}
                      </a>
                    </div>
                  </div>
                </div>

                <div className="bg-gray-50/80 border-t border-gray-100 px-4 py-2 flex items-center justify-between text-[10px] font-bold text-gray-500 gap-2">
                  <span className="truncate">KITS-EOS | EVALIX Core Team</span>
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] text-gray-600 shrink-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    ACTIVE
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* =========================================================================
          SECTION 2 (SECOND PRIORITY): FACULTY MEMBERS
          ========================================================================= */}
      <section className="bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-8 shadow-2xs space-y-6">
        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-gray-100 pb-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-50 text-kits-blue border border-blue-100">
              <GraduationCap className="h-3 w-3" />
              <span>Institutional Guidance</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
              Faculty Members
            </h2>
            <p className="text-xs text-gray-500 font-medium">
              Academic mentorship, examination cell guidance, and institutional leadership.
            </p>
          </div>

          <div className="text-left sm:text-right shrink-0">
            <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 block">
              2
            </span>
            <span className="text-xs font-bold text-gray-700">
              Faculty Guidance
            </span>
          </div>
        </div>

        {/* Faculty Cards Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
          {/* 1. Prof. J. N. V. Sravan Kumar — Prominent Dark Navy-Blue Card (Spans 2 cols on desktop) */}
          <div className="lg:col-span-2 bg-[#002855] text-white rounded-2xl p-6 shadow-md border border-slate-700/60 flex flex-col justify-between space-y-4 relative overflow-hidden">
            <div className="space-y-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5">
                  {/* Clean Initials-based Placeholder */}
                  <div className="h-16 w-16 rounded-2xl bg-white/10 border border-white/20 flex flex-col items-center justify-center text-white shrink-0">
                    <span className="text-xl font-black tracking-tight">{FACULTY_MEMBERS[0].initials}</span>
                    <span className="text-[9px] font-mono font-bold text-amber-300 uppercase">Mentor</span>
                  </div>

                  <div>
                    <span className="inline-block px-2.5 py-0.5 rounded-md bg-amber-400/20 text-amber-300 font-mono text-[10px] font-bold border border-amber-400/30">
                      {FACULTY_MEMBERS[0].role}
                    </span>
                    <h3 className="text-lg sm:text-xl font-black text-white tracking-tight mt-1">
                      {FACULTY_MEMBERS[0].name}
                    </h3>
                    <p className="text-xs font-semibold text-slate-300 mt-0.5">
                      {FACULTY_MEMBERS[0].designations.join(' • ')}
                    </p>
                  </div>
                </div>
              </div>

              <div className="pt-2">
                <p className="text-xs sm:text-[13px] text-slate-200 leading-relaxed font-normal">
                  {FACULTY_MEMBERS[0].biography}
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-white/10 flex items-center justify-between text-[10px] text-slate-400 font-mono">
              <span>Autonomous Examination Governance</span>
              <span className="text-emerald-400 font-bold">KITS Akshar</span>
            </div>
          </div>

          {/* 2. Dr. R Bulli Babu — Clean Institutional Card */}
          <div className="bg-gray-50/70 hover:bg-white rounded-2xl border border-gray-200/90 p-6 shadow-2xs hover:shadow-xs transition duration-200 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="h-14 w-14 rounded-2xl bg-blue-50 text-kits-blue border border-blue-100 flex items-center justify-center font-black text-base shrink-0">
                  {FACULTY_MEMBERS[1].initials}
                </div>
                <span className="font-mono text-[9px] font-black uppercase tracking-wider text-kits-blue bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100">
                  {FACULTY_MEMBERS[1].role}
                </span>
              </div>

              <div>
                <h3 className="text-base font-black text-gray-900 tracking-tight">
                  {FACULTY_MEMBERS[1].name}
                </h3>
                <p className="text-xs font-semibold text-kits-blue mt-0.5">
                  {FACULTY_MEMBERS[1].designations[0]}
                </p>
                <p className="text-xs text-gray-600 leading-relaxed font-normal mt-2.5">
                  {FACULTY_MEMBERS[1].biography}
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-gray-200/60 flex items-center justify-between text-[10px] text-gray-400 font-semibold">
              <span>Departmental Leadership</span>
              <span className="font-mono text-[9px]">KITS-EOS</span>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 3 (THIRD PRIORITY): STUDENT SUPPORTERS
          ========================================================================= */}
      <section className="bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-8 shadow-2xs space-y-6">
        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-gray-100 pb-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-50 text-purple-700 border border-purple-100">
              <Users className="h-3 w-3" />
              <span>Coordination & Collaboration</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
              Student Supporters
            </h2>
            <p className="text-xs text-gray-500 font-medium">
              Senior student reviewers and dedicated coordinators who supported planning, communication, and on-ground execution.
            </p>
          </div>

          <div className="text-left sm:text-right shrink-0">
            <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 block">
              3
            </span>
            <span className="text-xs font-bold text-gray-700">
              5 Student Coordinators | 2 Senior Advisors
            </span>
          </div>
        </div>

        {/* Collective Description Notice */}
        <div className="p-3.5 rounded-2xl bg-gray-50 border border-gray-200/80 text-xs text-gray-600 leading-relaxed">
          <p>
            <strong className="text-gray-900">Assessment Execution Note: </strong>
            Supported the planning, student coordination, communication, and on-ground execution of the C Programming Technical Quiz conducted through EVALIX. Their contribution helped make the platform's first real-world institutional assessment implementation successful.
          </p>
        </div>

        {/* Student Supporters Grid: Noor & Bhavani FIRST, followed by the 5 Coordinators */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {STUDENT_SUPPORTERS.map((supporter, idx) => (
            <div
              key={supporter.id}
              className="bg-gray-50/70 hover:bg-white rounded-2xl border border-gray-200/90 p-4 shadow-2xs hover:shadow-xs hover:border-kits-blue/40 transition duration-200 flex flex-col justify-between space-y-3 group"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`h-10 w-10 rounded-xl flex items-center justify-center font-black text-xs tracking-wider shadow-2xs border ${supporter.accent} group-hover:scale-105 transition`}
                  >
                    {supporter.initials}
                  </div>
                  <span className="font-mono text-[9px] font-bold text-gray-400 uppercase">
                    #{idx + 1}
                  </span>
                </div>

                <div>
                  <h4 className="text-xs sm:text-sm font-black text-gray-900 tracking-tight group-hover:text-kits-red transition leading-snug">
                    {supporter.name}
                  </h4>
                  <p className="text-[11px] font-semibold text-kits-blue mt-0.5">
                    {supporter.role}
                  </p>
                  {supporter.designation && (
                    <p className="text-[10px] font-medium text-gray-400 mt-0.5">
                      {supporter.designation}
                    </p>
                  )}
                  <p className="text-[11px] text-gray-600 leading-relaxed font-normal mt-2">
                    {supporter.description}
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-gray-200/60 flex items-center justify-between text-[10px] text-gray-400 font-semibold">
                <span className="truncate max-w-[140px]">{supporter.department}</span>
                <span className="font-mono text-[9px] text-emerald-600 font-bold shrink-0">VERIFIED</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* =========================================================================
          SECTION 4: OFFICIAL KITS SUPPORT
          ========================================================================= */}
      <section className="bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-8 shadow-2xs space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-gray-100 pb-4">
          <div className="space-y-1 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-50 text-kits-blue border border-blue-100">
              <Building2 className="h-3 w-3" />
              <span>Campus Administration & Helpdesk</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
              Official KITS Support
            </h2>
            <p className="text-xs text-gray-500 font-medium">
              Official institutional assistance, campus helpdesk, and general college administration.
            </p>
          </div>

          <div className="text-left md:text-right shrink-0">
            <span className="text-[10px] font-black uppercase tracking-widest text-gray-400 block">
              Official Desk
            </span>
            <span className="text-xs font-bold text-gray-700">
              Administrative Secretariat
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Official Support Email */}
          <div className="bg-gray-50/70 hover:bg-white rounded-2xl border border-gray-200/80 p-4 shadow-2xs hover:shadow-xs hover:border-kits-red/40 transition flex flex-col justify-between space-y-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="h-9 w-9 rounded-xl bg-red-50 text-kits-red flex items-center justify-center font-bold border border-red-100">
                  <Mail className="h-4 w-4" />
                </div>
                <span className="text-[9px] font-black uppercase tracking-widest text-kits-red bg-red-50/60 px-1.5 py-0.5 rounded">
                  Official
                </span>
              </div>
              <div>
                <h3 className="text-xs font-black text-gray-900 uppercase tracking-wide">
                  Support Email
                </h3>
                <p className="text-[10px] text-gray-500 mt-0.5">
                  Direct administrative desk
                </p>
              </div>
            </div>

            <div className="pt-2 border-t border-gray-200/60 space-y-1">
              <a
                href="mailto:principalkitsakshar@gmail.com"
                className="text-xs font-mono font-bold text-kits-blue hover:underline block break-all"
              >
                principalkitsakshar@gmail.com
              </a>
              <a
                href="mailto:principal@kitsakshar.ac.in"
                className="text-xs font-mono font-bold text-kits-blue hover:underline block break-all"
              >
                principal@kitsakshar.ac.in
              </a>
            </div>
          </div>

          {/* Card 2: Campus Helpline */}
          <div className="bg-gray-50/70 hover:bg-white rounded-2xl border border-gray-200/80 p-4 shadow-2xs hover:shadow-xs hover:border-kits-blue/40 transition flex flex-col justify-between space-y-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="h-9 w-9 rounded-xl bg-blue-50 text-kits-blue flex items-center justify-center font-bold border border-blue-100">
                  <Phone className="h-4 w-4" />
                </div>
                <span className="text-[9px] font-black uppercase tracking-widest text-kits-blue bg-blue-50/60 px-1.5 py-0.5 rounded">
                  Helpline
                </span>
              </div>
              <div>
                <h3 className="text-xs font-black text-gray-900 uppercase tracking-wide">
                  Campus Helpline
                </h3>
                <p className="text-[10px] text-gray-500 mt-0.5">
                  Direct voice assistance
                </p>
              </div>
            </div>

            <div className="pt-2 border-t border-gray-200/60 space-y-1">
              <a
                href="tel:08632288887"
                className="text-xs font-mono font-bold text-gray-900 hover:text-kits-blue transition block"
              >
                0863-2288887
              </a>
              <div className="flex items-center gap-1 text-[10px] text-gray-500">
                <Clock className="h-3 w-3 text-gray-400 shrink-0" />
                <span>Mon–Sat: 9:30 AM–4:00 PM IST</span>
              </div>
            </div>
          </div>

          {/* Card 3: Campus Location */}
          <div className="bg-gray-50/70 hover:bg-white rounded-2xl border border-gray-200/80 p-4 shadow-2xs hover:shadow-xs hover:border-amber-600/40 transition flex flex-col justify-between space-y-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="h-9 w-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center font-bold border border-amber-100">
                  <MapPin className="h-4 w-4" />
                </div>
                <span className="text-[9px] font-black uppercase tracking-widest text-amber-700 bg-amber-50/60 px-1.5 py-0.5 rounded">
                  Venue
                </span>
              </div>
              <div>
                <h3 className="text-xs font-black text-gray-900 uppercase tracking-wide">
                  Campus Venue
                </h3>
                <p className="text-[10px] text-gray-500 mt-0.5">
                  Institutional address
                </p>
              </div>
            </div>

            <div className="pt-2 border-t border-gray-200/60">
              <p className="text-xs font-medium text-gray-700 leading-snug">
                KITS Akshar Institute of Technology, NH16, Yanamadala, Guntur, AP 522019
              </p>
            </div>
          </div>

          {/* Card 4: Web Portal */}
          <div className="bg-gray-50/70 hover:bg-white rounded-2xl border border-gray-200/80 p-4 shadow-2xs hover:shadow-xs hover:border-emerald-600/40 transition flex flex-col justify-between space-y-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="h-9 w-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold border border-emerald-100">
                  <Globe className="h-4 w-4" />
                </div>
                <span className="text-[9px] font-black uppercase tracking-widest text-emerald-700 bg-emerald-50/60 px-1.5 py-0.5 rounded">
                  Official
                </span>
              </div>
              <div>
                <h3 className="text-xs font-black text-gray-900 uppercase tracking-wide">
                  Institution Website
                </h3>
                <p className="text-[10px] text-gray-500 mt-0.5">
                  Academic portal
                </p>
              </div>
            </div>

            <div className="pt-2 border-t border-gray-200/60 space-y-1">
              <a
                href="https://www.kitsakshar.ac.in/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-kits-blue hover:underline break-all"
              >
                <span>kitsakshar.ac.in</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 5: FREQUENTLY ASKED QUESTIONS (FAQ)
          ========================================================================= */}
      <section className="bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-8 shadow-2xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 border-b border-gray-100 pb-4">
          <div className="space-y-1">
            <span className="text-[10px] font-black uppercase tracking-widest text-kits-red block">
              Self Help
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
              Frequently Asked Questions
            </h2>
          </div>
          <p className="text-xs text-gray-500 font-medium">
            Common questions regarding tokens, passes, assessments, and events.
          </p>
        </div>

        <div className="space-y-2.5">
          {faqs.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={idx}
                className="rounded-2xl border border-gray-200/90 overflow-hidden bg-white transition shadow-2xs"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full p-4 text-left flex items-center justify-between gap-4 font-black text-xs sm:text-sm text-gray-900 hover:bg-gray-50/80 transition cursor-pointer"
                  aria-expanded={isOpen}
                >
                  <span className="leading-snug">{faq.question}</span>
                  <div
                    className={`p-1 rounded-lg shrink-0 transition ${isOpen ? 'bg-red-50 text-kits-red' : 'bg-gray-100 text-gray-500'
                      }`}
                  >
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </div>
                </button>

                {isOpen && (
                  <div className="p-4 pt-0 text-xs text-gray-600 font-normal leading-relaxed border-t border-gray-100 bg-gray-50/40">
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
