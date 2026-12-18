import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  User,
  ShieldCheck,
  Mail,
  LogOut,
  KeyRound,
  GraduationCap,
  CheckCircle2,
  AlertCircle,
  Clock,
} from 'lucide-react';
import { supabase, formatDateTime12h, type StudentProfile } from '@kits-eos/shared';
import { useAuth } from '../../context/AuthContext';
import { LogoutConfirmationModal } from '../../components/ui/LogoutConfirmationModal';
import { LinkStudentProfileModal } from '../../components/ui/LinkStudentProfileModal';

type LinkedStudentSummary = Pick<
  StudentProfile,
  'user_id' | 'full_name' | 'roll_number' | 'department' | 'section' | 'year_of_study' | 'account_status'
>;

export function AdminAccount() {
  const { user, role, status, isAllowlisted, signOut } = useAuth();
  const [studentProfile, setStudentProfile] = useState<LinkedStudentSummary | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);
  const [isLinkStudentModalOpen, setIsLinkStudentModalOpen] = useState(false);

  const loadLinkedStudentProfile = useCallback(async () => {
    if (!user?.id) {
      setStudentProfile(null);
      setLoadingProfile(false);
      return;
    }

    setLoadingProfile(true);
    setProfileError(null);
    try {
      const { data, error } = await supabase
        .from('student_profiles')
        .select('user_id, full_name, roll_number, department, section, year_of_study, account_status')
        .eq('user_id', user.id)
        .maybeSingle();

      if (error) {
        setProfileError('Unable to check student profile linkage right now.');
        setStudentProfile(null);
      } else {
        setStudentProfile((data as LinkedStudentSummary | null) ?? null);
      }
    } catch {
      setProfileError('Unable to check student profile linkage right now.');
      setStudentProfile(null);
    } finally {
      setLoadingProfile(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadLinkedStudentProfile();
  }, [loadLinkedStudentProfile]);

  const handleConfirmLogout = async () => {
    setIsLogoutModalOpen(false);
    await signOut();
  };

  const displayName =
    (user?.user_metadata?.full_name as string | undefined) ||
    (user?.user_metadata?.name as string | undefined) ||
    'Administrator';

  const authProvider =
    (user?.app_metadata?.provider as string | undefined)?.toUpperCase() || 'INSTITUTIONAL AUTH';

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-8">
      {/* Header Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/admin"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-500 hover:text-kits-red transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Dashboard</span>
          </Link>
          <h1 className="text-2xl font-black text-gray-900 tracking-tight">My Account</h1>
          <p className="text-sm text-gray-500">
            Manage your institutional administrator profile, role verification, and portal session.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsLogoutModalOpen(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200/80 text-kits-red text-xs font-black uppercase tracking-wider transition cursor-pointer min-h-[42px]"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </div>

      {/* Administrator Identity Card */}
      <div className="bg-white rounded-2xl border border-gray-200/80 shadow-xs overflow-hidden">
        <div className="p-6 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-gradient-to-r from-blue-50/50 via-white to-red-50/30">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-kits-blue text-white flex items-center justify-center shadow-sm shrink-0">
              <User className="w-7 h-7" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-black text-gray-900 truncate">{displayName}</h2>
              <p className="text-sm font-medium text-gray-600 flex items-center gap-1.5 truncate">
                <Mail className="w-3.5 h-3.5 text-kits-blue shrink-0" />
                <span className="truncate">{user?.email || 'Not available'}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-red-50 text-kits-red border border-red-200">
              <ShieldCheck className="w-3.5 h-3.5" />
              {role || 'ADMIN'}
            </span>
            <span
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold border ${
                status === 'ACTIVE'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border-amber-200'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {status || 'ACTIVE'}
            </span>
          </div>
        </div>

        <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div className="p-4 rounded-xl bg-gray-50/80 border border-gray-200/70 space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
              Admin Workspace Context
            </span>
            <p className="font-bold text-gray-900">Administrative Control Portal (`/admin`)</p>
            <p className="text-xs text-gray-500">
              Navigation and profile routes remain isolated within the Admin application.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-gray-50/80 border border-gray-200/70 space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
              Allowlist Authorization
            </span>
            <p className="font-bold text-gray-900 flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-kits-blue" />
              {isAllowlisted ? 'Verified Institutional Admin Allowlist' : 'Not Allowlisted'}
            </p>
            <p className="text-xs text-gray-500">Auth Provider: {authProvider}</p>
          </div>

          <div className="p-4 rounded-xl bg-gray-50/80 border border-gray-200/70 space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
              Account Identifier
            </span>
            <p className="font-mono text-xs font-semibold text-gray-800 break-all">
              {user?.id || '—'}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-gray-50/80 border border-gray-200/70 space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
              Last Sign-In
            </span>
            <p className="font-bold text-gray-900 flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-gray-500" />
              {user?.last_sign_in_at ? formatDateTime12h(user.last_sign_in_at) : 'Current session'}
            </p>
          </div>
        </div>
      </div>

      {/* Coexisting Student Record Info (Strictly Scoped — No External Redirect) */}
      <div className="bg-white rounded-2xl border border-gray-200/80 shadow-xs p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-kits-blue flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-black text-gray-900">Associated Student Profile Status</h3>
              <p className="text-xs text-gray-500">
                Displays whether this email also holds a student profile in EVALIX without leaving the Admin portal.
              </p>
            </div>
          </div>

          {!loadingProfile && !studentProfile && (
            <button
              type="button"
              onClick={() => setIsLinkStudentModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-50 text-kits-blue border border-blue-200 hover:bg-blue-100 transition cursor-pointer self-start sm:self-auto"
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span>Link Student Profile</span>
            </button>
          )}
        </div>

        {loadingProfile ? (
          <p className="text-xs text-gray-500 py-2">Checking linked student record...</p>
        ) : profileError ? (
          <div className="flex items-center gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{profileError}</span>
          </div>
        ) : studentProfile ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-xl bg-blue-50/40 border border-blue-100 text-xs">
            <div>
              <span className="text-gray-400 font-bold uppercase text-[10px]">Student Name</span>
              <p className="font-bold text-gray-900 mt-0.5">{studentProfile.full_name}</p>
            </div>
            <div>
              <span className="text-gray-400 font-bold uppercase text-[10px]">Roll Number</span>
              <p className="font-bold text-gray-900 mt-0.5">{studentProfile.roll_number}</p>
            </div>
            <div>
              <span className="text-gray-400 font-bold uppercase text-[10px]">Cohort</span>
              <p className="font-bold text-gray-900 mt-0.5">
                {studentProfile.department} — Year {studentProfile.year_of_study}
                {studentProfile.section ? ` (${studentProfile.section})` : ''}
              </p>
            </div>
          </div>
        ) : (
          <p className="text-xs text-gray-500">
            No student profile is linked to this administrator account.
          </p>
        )}
      </div>

      <LogoutConfirmationModal
        isOpen={isLogoutModalOpen}
        onClose={() => setIsLogoutModalOpen(false)}
        onConfirm={handleConfirmLogout}
      />

      <LinkStudentProfileModal
        isOpen={isLinkStudentModalOpen}
        onClose={() => setIsLinkStudentModalOpen(false)}
        onSuccess={() => {
          setIsLinkStudentModalOpen(false);
          loadLinkedStudentProfile();
        }}
        defaultFullName={displayName === 'Administrator' ? '' : displayName}
        defaultEmail={user?.email || ''}
      />
    </div>
  );
}

export default AdminAccount;
