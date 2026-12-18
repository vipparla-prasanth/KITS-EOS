import React, { useState, useEffect } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { 
  UserCheck, 
  AlertCircle, 
  ShieldCheck, 
  CheckCircle2, 
  LogOut,
  Mail,
  Loader2,
  GraduationCap
} from 'lucide-react';
import { DEPARTMENTS, DEFAULT_COLLEGE, CollegeSelect, VALID_SECTION_LETTERS, isValidSection, CURRENT_PRIVACY_NOTICE_VERSION, handleUppercaseInputChange } from '@kits-eos/shared';

export function CompleteProfile() {
  const { user, profile, completeProfile, assignInitialSection, signOut, isLoading, isAuthTransitioning } = useAuth();
  const navigate = useNavigate();

  const isExistingAccountMissingSection = Boolean(
    profile && (!profile.section || !isValidSection(profile.section, profile.other_section))
  );

  // Form Fields - strictly structured:
  // 1. Academic Year (1st..4th)
  // 2. Department
  // 3. Section (A..F, Other)
  const [yearOfStudy, setYearOfStudy] = useState<number>(profile?.year_of_study || 3);
  const [department, setDepartment] = useState<string>(profile?.department || DEPARTMENTS[0]);
  const [otherDepartment, setOtherDepartment] = useState(profile?.other_department || '');
  const [section, setSection] = useState<string>(profile?.section || '');
  const [otherSection, setOtherSection] = useState(profile?.other_section || '');
  const [college, setCollege] = useState(profile?.college || DEFAULT_COLLEGE);
  const [fullName, setFullName] = useState(profile?.full_name || user?.user_metadata?.full_name || '');
  const [rollNumber, setRollNumber] = useState(profile?.roll_number || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [privacyAcknowledged, setPrivacyAcknowledged] = useState(Boolean(profile));

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Synchronize state if profile loads asynchronously
  useEffect(() => {
    if (profile) {
      if (profile.year_of_study) setYearOfStudy(profile.year_of_study);
      if (profile.department) setDepartment(profile.department);
      if (profile.other_department) setOtherDepartment(profile.other_department);
      if (profile.section) setSection(profile.section);
      if (profile.other_section) setOtherSection(profile.other_section);
      if (profile.college) setCollege(profile.college);
      if (profile.full_name) setFullName(profile.full_name);
      if (profile.roll_number) setRollNumber(profile.roll_number);
      if (profile.phone) setPhone(profile.phone);
      setPrivacyAcknowledged(true);
    }
  }, [profile]);

  if (isLoading || isAuthTransitioning) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-kits-red"></div>
      </div>
    );
  }

  // If unauthenticated, redirect to login
  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // If profile is fully complete including valid section (standard or custom), redirect to dashboard
  const isProfileFullyComplete = Boolean(
    profile &&
    profile.full_name &&
    profile.roll_number &&
    profile.department &&
    profile.year_of_study &&
    isValidSection(profile.section, profile.other_section)
  );

  if (isProfileFullyComplete) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleDepartmentChange = (newDept: string) => {
    setDepartment(newDept);
    if (newDept !== 'OTHER') {
      setOtherDepartment('');
    }
  };

  const handleSectionChange = (newSec: string) => {
    setSection(newSec);
    if (newSec !== 'OTHER') {
      setOtherSection('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanSection = section.trim().toUpperCase();
    if (!cleanSection) {
      setErrorMessage('Please select an academic section (A, B, C, D, E, F, or Other).');
      return;
    }

    if (cleanSection === 'OTHER') {
      const cleanOtherSec = otherSection.trim();
      if (!cleanOtherSec) {
        setErrorMessage('Please specify your custom section name.');
        return;
      }
      if (cleanOtherSec.length > 50) {
        setErrorMessage('Custom section name must not exceed 50 characters.');
        return;
      }
    } else if (!VALID_SECTION_LETTERS.includes(cleanSection as any)) {
      setErrorMessage('Please select a valid academic section (A, B, C, D, E, F, or Other).');
      return;
    }

    if (!department.trim()) {
      setErrorMessage('Please select your department.');
      return;
    }

    if (department === 'OTHER') {
      const cleanOtherDept = otherDepartment.trim();
      if (!cleanOtherDept) {
        setErrorMessage('Please specify your department name.');
        return;
      }
      if (cleanOtherDept.length > 255) {
        setErrorMessage('Department name must not exceed 255 characters.');
        return;
      }
    }

    const finalOtherSection = cleanSection === 'OTHER' ? otherSection.trim().toUpperCase() : null;
    const finalOtherDepartment = department === 'OTHER' ? otherDepartment.trim().toUpperCase() : null;

    // If existing account only missing section, assign section directly
    if (isExistingAccountMissingSection) {
      try {
        setIsSubmitting(true);
        const result = await assignInitialSection(cleanSection, finalOtherSection);
        if (!result.success) {
          const rawErr = result.error?.message || result.message || '';
          if (
            rawErr.includes('schema cache') ||
            rawErr.includes('Could not find the function') ||
            rawErr.includes('candidate function') ||
            rawErr.includes('PGRST202') ||
            rawErr.includes('PGRST204')
          ) {
            console.error('[CompleteProfile] Academic section onboarding RPC is awaiting database migration deployment:', rawErr);
            setErrorMessage(
              'Academic section onboarding is temporarily awaiting database migration deployment. Please contact your administrator to apply pending database migrations.'
            );
          } else {
            setErrorMessage(rawErr || 'Failed to save academic section.');
          }
          return;
        }
        navigate('/dashboard', { replace: true });
        return;
      } catch (err: any) {
        console.error('Assign section error:', err);
        const rawErr = err?.message || '';
        if (
          rawErr.includes('schema cache') ||
          rawErr.includes('Could not find the function') ||
          rawErr.includes('candidate function') ||
          rawErr.includes('PGRST202') ||
          rawErr.includes('PGRST204')
        ) {
          setErrorMessage(
            'Academic section onboarding is temporarily awaiting database migration deployment. Please contact your administrator to apply pending database migrations.'
          );
        } else {
          setErrorMessage(rawErr || 'An unexpected error occurred while saving your section.');
        }
        return;
      } finally {
        setIsSubmitting(false);
      }
    }

    // New profile completion
    if (!fullName.trim() || !rollNumber.trim() || !phone.trim()) {
      setErrorMessage('Please fill in all required student profile details.');
      return;
    }

    if (!college.trim()) {
      setErrorMessage('Please select or enter your college / institution name.');
      return;
    }

    if (phone.trim().length < 10) {
      setErrorMessage('A valid 10-digit mobile number is required.');
      return;
    }

    if (!privacyAcknowledged) {
      setErrorMessage('Please read and acknowledge the Privacy Notice to continue.');
      return;
    }

    try {
      setIsSubmitting(true);
      const result = await completeProfile({
        full_name: fullName.trim().toUpperCase(),
        roll_number: rollNumber.trim().toUpperCase(),
        college: college.trim(),
        department: department.trim(),
        section: cleanSection,
        other_section: finalOtherSection,
        other_department: finalOtherDepartment,
        year_of_study: Number(yearOfStudy),
        phone: phone.trim(),
        privacy_acknowledged: true,
        privacy_notice_version: CURRENT_PRIVACY_NOTICE_VERSION,
      });

      if (!result.success) {
        const rawErr = result.error?.message || result.message || '';
        if (
          rawErr.includes('schema cache') ||
          rawErr.includes('Could not find the function') ||
          rawErr.includes('PGRST202')
        ) {
          console.error('[CompleteProfile] Student profile completion RPC is awaiting database migration deployment:', rawErr);
          setErrorMessage(
            'Student profile onboarding is temporarily awaiting database migration deployment. Please contact your administrator to apply pending database migrations.'
          );
        } else if (result.code === 'DUPLICATE_ROLL_NUMBER') {
          setErrorMessage(
            result.message || `An account with Roll Number "${rollNumber.trim().toUpperCase()}" already exists. Please verify your roll number.`
          );
        } else {
          setErrorMessage(rawErr || 'Failed to complete profile.');
        }
        return;
      }

      // Profile complete! Route to dashboard
      navigate('/dashboard', { replace: true });
    } catch (err: any) {
      console.error('Complete profile error:', err);
      const rawErr = err?.message || '';
      if (
        rawErr.includes('schema cache') ||
        rawErr.includes('Could not find the function') ||
        rawErr.includes('PGRST202')
      ) {
        setErrorMessage(
          'Student profile onboarding is temporarily awaiting database migration deployment. Please contact your administrator to apply pending database migrations.'
        );
      } else {
        setErrorMessage(rawErr || 'An unexpected error occurred while saving your profile.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="w-full min-h-[80vh] flex items-center justify-center py-6 sm:py-12 px-4 selection:bg-red-200 page-enter">
      <div className="relative w-full max-w-xl bg-white rounded-3xl shadow-xl border border-gray-200 overflow-hidden">
        {/* Header Banner */}
        <div className="bg-gradient-to-r from-slate-900 via-[#002855] to-[#003366] text-white p-6 sm:p-8">
          <div className="flex items-center justify-between gap-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-400/30">
              <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse"></span>
              <span>Account Onboarding Incomplete</span>
            </div>

            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-slate-200 transition cursor-pointer"
              title="Sign in with a different account"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>

          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white mt-4 flex items-center gap-2">
            <UserCheck className="h-7 w-7 text-amber-400" />
            Complete Your Student Profile
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 mt-2 leading-relaxed">
            Your login account is verified. To participate in KITS-EOS flagship competitions, generate digital ID cards, and access your student console, please complete your official academic details.
          </p>

          <div className="mt-4 pt-3 border-t border-white/10 flex items-center gap-2 text-xs font-mono text-slate-300">
            <Mail className="h-3.5 w-3.5 text-blue-300 shrink-0" />
            <span className="text-slate-400">Authenticated Email:</span>
            <span className="font-bold text-white bg-white/10 px-2 py-0.5 rounded border border-white/10">
              {user.email}
            </span>
          </div>
        </div>

        {/* Form Body */}
        <div className="p-6 sm:p-8 space-y-5">
          {errorMessage && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-700 flex items-start gap-3 shadow-2xs">
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-kits-red" />
              <div>
                <span className="font-bold block mb-0.5">Profile Validation Notice</span>
                <span>{errorMessage}</span>
              </div>
            </div>
          )}

          {isExistingAccountMissingSection && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-800 flex items-start gap-3 shadow-2xs">
              <GraduationCap className="h-5 w-5 shrink-0 mt-0.5 text-amber-600" />
              <div>
                <span className="font-bold block mb-0.5">Mandatory Section Selection Required</span>
                <span>
                  Welcome back! Your academic profile requires an official Section assignment (A, B, C, D, E, or F) to access the student portal, participate in assessments, and view registrations.
                </span>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} autoComplete="off" className="space-y-4 text-xs font-semibold text-gray-700">
            {/* 1. Academic Year (1st, 2nd, 3rd, or 4th Year) */}
            <div>
              <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-500 mb-1">
                1. Academic Year of Study <span className="text-red-500">*</span>
              </label>
              <select
                required
                disabled={isExistingAccountMissingSection}
                value={yearOfStudy}
                onChange={(e) => setYearOfStudy(Number(e.target.value))}
                className={`w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-xs text-gray-900 bg-white focus:ring-1 focus:ring-kits-blue focus:border-kits-blue ${
                  isExistingAccountMissingSection ? 'bg-gray-100 cursor-not-allowed opacity-80' : 'cursor-pointer'
                }`}
              >
                <option value={1}>1st Year</option>
                <option value={2}>2nd Year</option>
                <option value={3}>3rd Year</option>
                <option value={4}>4th Year</option>
              </select>
            </div>

            {/* 2. Department */}
            <div>
              <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-500 mb-1">
                2. Department / Program <span className="text-red-500">*</span>
              </label>
              <select
                required
                disabled={isExistingAccountMissingSection}
                value={department}
                onChange={(e) => handleDepartmentChange(e.target.value)}
                className={`w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-xs text-gray-900 bg-white focus:ring-1 focus:ring-kits-blue focus:border-kits-blue ${
                  isExistingAccountMissingSection ? 'bg-gray-100 cursor-not-allowed opacity-80' : 'cursor-pointer'
                }`}
              >
                {DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>

            {department === 'OTHER' && (
              <div>
                <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-500 mb-1">
                  Specify Department Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={255}
                  disabled={isExistingAccountMissingSection}
                  placeholder="Enter your department name"
                  value={otherDepartment}
                  onChange={(e) => handleUppercaseInputChange(e, setOtherDepartment)}
                  className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-xs uppercase text-gray-900 focus:ring-1 focus:ring-kits-blue focus:border-kits-blue"
                />
              </div>
            )}

            {/* 3. Section (A, B, C, D, E, F, or Other) */}
            <div className="p-3.5 bg-blue-50/50 rounded-2xl border border-blue-200">
              <label className="block uppercase text-[10px] font-black tracking-wider text-blue-900 mb-1">
                3. Section Assignment <span className="text-red-500">*</span>
              </label>
              <p className="text-[10px] text-blue-700/80 mb-2 font-normal leading-tight">
                Select your designated section (A through F) or choose Other to enter a custom section.
              </p>
              <select
                required
                value={section}
                onChange={(e) => handleSectionChange(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-blue-300 rounded-xl text-xs font-bold text-gray-900 bg-white focus:ring-2 focus:ring-kits-blue focus:border-kits-blue cursor-pointer"
              >
                <option value="">-- Select Section (A, B, C, D, E, F, or Other) --</option>
                {VALID_SECTION_LETTERS.map((s) => (
                  <option key={s} value={s}>
                    Section {s}
                  </option>
                ))}
                <option value="OTHER">Other (Custom Section)</option>
              </select>

              {section === 'OTHER' && (
                <div className="mt-3">
                  <label className="block uppercase text-[10px] font-black tracking-wider text-blue-900 mb-1">
                    Specify Custom Section <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={50}
                    placeholder="e.g. AI-1, CSBS-B, or Custom Section"
                    value={otherSection}
                    onChange={(e) => handleUppercaseInputChange(e, setOtherSection)}
                    className="w-full px-3.5 py-2.5 border border-blue-300 rounded-xl text-xs font-semibold uppercase text-gray-900 bg-white focus:ring-2 focus:ring-kits-blue focus:border-kits-blue"
                  />
                  <p className="text-[10px] text-blue-700/80 mt-1">
                    Maximum 50 characters. This section name will be saved and displayed across internal systems.
                  </p>
                </div>
              )}
            </div>

            {/* Student Legal Identity & Contact Details */}
            <div>
              <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-500 mb-1">
                Full Legal Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                disabled={isExistingAccountMissingSection}
                placeholder="e.g. JOHN DOE"
                value={fullName}
                onChange={(e) => handleUppercaseInputChange(e, setFullName)}
                className={`w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-xs uppercase text-gray-900 focus:ring-1 focus:ring-kits-blue focus:border-kits-blue ${
                  isExistingAccountMissingSection ? 'bg-gray-100 cursor-not-allowed opacity-80' : ''
                }`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-500 mb-1">
                  Roll Number <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  disabled={isExistingAccountMissingSection}
                  placeholder="e.g. 24JK1A1201"
                  value={rollNumber}
                  onChange={(e) => handleUppercaseInputChange(e, setRollNumber)}
                  className={`w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-xs font-mono uppercase text-gray-900 focus:ring-1 focus:ring-kits-blue focus:border-kits-blue ${
                    isExistingAccountMissingSection ? 'bg-gray-100 cursor-not-allowed opacity-80' : ''
                  }`}
                />
              </div>

              <div>
                <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-500 mb-1">
                  Mobile Phone <span className="text-red-500">*</span>
                </label>
                <input
                  type="tel"
                  required
                  disabled={isExistingAccountMissingSection}
                  maxLength={10}
                  placeholder="10-digit mobile number"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                  className={`w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-xs font-mono text-gray-900 focus:ring-1 focus:ring-kits-blue focus:border-kits-blue ${
                    isExistingAccountMissingSection ? 'bg-gray-100 cursor-not-allowed opacity-80' : ''
                  }`}
                />
              </div>
            </div>

            <div>
              <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-500 mb-1">
                College / Institution <span className="text-red-500">*</span>
              </label>
              {isExistingAccountMissingSection ? (
                <input
                  type="text"
                  disabled
                  value={college}
                  className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-xs text-gray-900 bg-gray-100 cursor-not-allowed opacity-80"
                />
              ) : (
                <CollegeSelect
                  value={college}
                  onChange={setCollege}
                  className="w-full text-xs"
                />
              )}
            </div>

            {/* Privacy Notice Box */}
            <div className="p-3.5 bg-blue-50/60 rounded-2xl border border-blue-200/80 space-y-2">
              <div className="flex items-center gap-1.5 text-blue-900 font-bold text-[11px]">
                <ShieldCheck className="h-4 w-4 text-kits-blue shrink-0" />
                <span>Privacy & Data Protection Notice</span>
              </div>
              <p className="text-[10px] text-gray-600 leading-relaxed font-normal">
                KITS-EOS collects your academic information to manage event participation, issue verified credentials, and maintain institutional records in compliance with Indian data governance standards.
              </p>
              <label className="flex items-start gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={privacyAcknowledged}
                  onChange={(e) => setPrivacyAcknowledged(e.target.checked)}
                  className="mt-0.5 rounded text-kits-blue focus:ring-kits-blue border-gray-300 h-3.5 w-3.5 cursor-pointer"
                />
                <span className="text-[10px] text-gray-700 font-medium leading-tight">
                  I have read and agree to the institutional{' '}
                  <a href="/privacy?tab=notice" target="_blank" rel="noopener noreferrer" className="font-bold text-kits-blue hover:underline">
                    Privacy Notice
                  </a>{' '}
                  and{' '}
                  <a href="/terms" target="_blank" rel="noopener noreferrer" className="font-bold text-kits-red hover:underline">
                    Terms & Conditions
                  </a>{' '}
                  (Version 4.0).
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3 px-4 rounded-xl bg-kits-red text-white text-xs font-black uppercase tracking-wider hover:bg-red-700 active:scale-95 transition shadow-lg shadow-red-900/20 flex items-center justify-center gap-2 cursor-pointer mt-4"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Saving Profile...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {isExistingAccountMissingSection
                      ? 'Save Section & Enter Student Portal'
                      : 'Complete Profile & Enter Student Portal'}
                  </span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
