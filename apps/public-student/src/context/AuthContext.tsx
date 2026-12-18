import React, { createContext, useContext, useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { supabase } from '@kits-eos/shared/src/api/client';
import {
  initSessionLifecycle,
  startSession,
  endSession,
  triggerExpiry,
  onSessionExpired,
  isSessionValid,
  RECOVERY_STORAGE_KEY,
  isRecoverySessionActive,
} from '@kits-eos/shared/src/utils/sessionLifecycle';
import { cleanupSessionNotifications } from '@kits-eos/shared/src/utils/notificationCleanup';
import { clearNotificationCenterCache } from '@kits-eos/shared/src/components/NotificationCenter';
import { CURRENT_PRIVACY_NOTICE_VERSION } from '@kits-eos/shared/src/utils/privacyNotice';
import { SessionExpiryNotice } from '@kits-eos/shared/src/components/SessionExpiryNotice';
import type { User as SupabaseUser, Session } from '@supabase/supabase-js';
import { clearCachedDashboardData } from '../services/dashboardDataService';
import { preloadTargetPageComponent, preloadTargetPageData } from '../services/pageReadinessService';

export interface StudentProfile {
  user_id: string;
  full_name: string;
  roll_number: string;
  college: string;
  department: string;
  section?: string | null;
  other_department?: string | null;
  other_section?: string | null;
  year_of_study: number;
  phone: string;
  name_change_used?: boolean;
  privacy_notice_version?: string | null;
  privacy_acknowledged_at?: string | null;
  updated_at?: string;
}

export interface DeactivatedAccountInfo {
  user_id: string;
  email: string;
  status: string;
  deactivated_at: string | null;
  scheduled_permanent_deletion_at: string | null;
  is_expired: boolean;
  days_remaining: number;
}

export interface SuspendedAccountInfo {
  user_id: string;
  email: string;
  account_status: 'SUSPENDED';
  suspension_reason: string;
  suspended_at: string | null;
  full_name?: string;
  roll_number?: string;
  pending_request?: {
    id: string;
    request_message: string;
    status: 'PENDING';
    created_at: string;
  } | null;
  latest_request?: {
    id: string;
    request_message: string;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    admin_response?: string | null;
    created_at: string;
    reviewed_at?: string | null;
  } | null;
}

interface AuthContextType {
  user: SupabaseUser | null;
  session: Session | null;
  profile: StudentProfile | null;
  deactivatedInfo: DeactivatedAccountInfo | null;
  suspendedInfo: SuspendedAccountInfo | null;
  isLoading: boolean;
  isAuthTransitioning: boolean;
  isRecoverySession: boolean;
  signIn: (email: string, pass: string, targetRoute?: string) => Promise<{ error: Error | null; deactivated?: boolean; suspended?: boolean; incomplete?: boolean }>;
  signUp: (email: string, pass: string, profileData: Omit<StudentProfile, 'user_id'>, targetRoute?: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearDeactivatedInfo: () => void;
  clearSuspendedInfo: () => void;
  reactivateAccount: (email: string) => Promise<{ error: Error | null }>;
  submitUnsuspensionRequest: (message: string) => Promise<{ success: boolean; message?: string; error?: Error | null }>;
  refreshAccountStatus: () => Promise<void>;
  completeProfile: (profileData: {
    full_name: string;
    roll_number: string;
    college: string;
    department: string;
    other_department?: string | null;
    year_of_study: number;
    phone: string;
    section: string;
    other_section?: string | null;
    privacy_acknowledged?: boolean;
    privacy_notice_version?: string;
  }) => Promise<{ success: boolean; error: Error | null; code?: string; message?: string }>;
  assignInitialSection: (section: string, other_section?: string | null) => Promise<{ success: boolean; error: Error | null; code?: string; message?: string }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUserRaw] = useState<SupabaseUser | null>(null);
  const userRef = useRef<SupabaseUser | null>(null);
  const setUser = (u: SupabaseUser | null) => {
    userRef.current = u;
    setUserRaw(u);
  };
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfileRaw] = useState<StudentProfile | null>(null);
  const profileRef = useRef<StudentProfile | null>(null);
  const setProfile = (p: StudentProfile | null) => {
    profileRef.current = p;
    setProfileRaw(p);
  };
  const [deactivatedInfo, setDeactivatedInfo] = useState<DeactivatedAccountInfo | null>(null);
  const [suspendedInfo, setSuspendedInfo] = useState<SuspendedAccountInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthTransitioning, setIsAuthTransitioning] = useState(false);
  const [isRecoverySession, setIsRecoverySession] = useState<boolean>(() => {
    return typeof window !== 'undefined' && (sessionStorage.getItem(RECOVERY_STORAGE_KEY) === 'true' || isRecoverySessionActive());
  });
  const isMountedRef = useRef(true);

  const inFlightStatusCheck = useRef<Map<string, Promise<any>>>(new Map());
  const inFlightProfileFetch = useRef<Map<string, Promise<StudentProfile | null>>>(new Map());

  const checkAccountStatus = useCallback(async (currentUser: SupabaseUser | null) => {
    // Phase 3: Guest / Unauthenticated guard: do not invoke authenticated-only RPC without valid session
    if (!currentUser || !currentUser.id || !isSessionValid()) {
      setDeactivatedInfo(null);
      setSuspendedInfo(null);
      return { deactivated: false, suspended: false };
    }

    if (inFlightStatusCheck.current.has(currentUser.id)) {
      return inFlightStatusCheck.current.get(currentUser.id)!;
    }

    const checkPromise = (async () => {
      try {
        let { data, error } = await supabase.rpc('get_student_account_status');

        if (error && ((error as any).status === 401 || (error as any).code === 'PGRST303' || error.message?.includes('JWT') || error.message?.includes('expired'))) {
          // Only inspect/refresh session when the RPC fails due to an auth/token issue
          const { data: sessionData } = await supabase.auth.getSession();
          if (sessionData?.session?.refresh_token) {
            const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession().catch(() => ({ data: null, error: new Error('Refresh error') }));
            if (!refreshErr && refreshed?.session) {
              const retryRes = await supabase.rpc('get_student_account_status');
              if (!retryRes.error && retryRes.data) {
                data = retryRes.data;
                error = null;
              }
            }
          }
        }

        if (!error && data) {
          if (data.status === 'DEACTIVATED') {
            const info = data as DeactivatedAccountInfo;
            if (info.is_expired) {
              await supabase.auth.signOut();
              setUser(null);
              setSession(null);
              setProfile(null);
              setDeactivatedInfo(null);
              setSuspendedInfo(null);
              return {
                deactivated: true,
                expired: true,
                suspended: false,
                error: new Error('Your account deactivation recovery period (15 days) has expired. This account is permanently scheduled for deletion.')
              };
            }

            setDeactivatedInfo(info);
            setSuspendedInfo(null);
            return { deactivated: true, expired: false, suspended: false, info };
          }

          if (data.account_status === 'SUSPENDED') {
            const sInfo: SuspendedAccountInfo = {
              user_id: currentUser.id,
              email: currentUser.email || '',
              account_status: 'SUSPENDED',
              suspension_reason: data.suspension_reason || 'Your account has been suspended due to violations of platform rules.',
              suspended_at: data.suspended_at || null,
              full_name: data.full_name || '',
              roll_number: data.roll_number || '',
              pending_request: data.pending_request || null,
              latest_request: data.latest_request || null,
            };
            setSuspendedInfo(sInfo);
            setDeactivatedInfo(null);
            return { deactivated: false, suspended: true, info: sInfo };
          }
        }
        setDeactivatedInfo(null);
        setSuspendedInfo(null);
        return { deactivated: false, suspended: false };
      } catch (e) {
        console.error('Failed to check student account status:', e);
        return { deactivated: false, suspended: false };
      } finally {
        inFlightStatusCheck.current.delete(currentUser.id);
      }
    })();

    inFlightStatusCheck.current.set(currentUser.id, checkPromise);
    return checkPromise;
  }, []);

  const fetchProfile = useCallback(async (userId: string): Promise<StudentProfile | null> => {
    if (inFlightProfileFetch.current.has(userId)) {
      return inFlightProfileFetch.current.get(userId)!;
    }

    const fetchPromise = (async () => {
      try {
        const { data, error } = await supabase
          .from('student_profiles')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle();

        if (!error && data) {
          setProfile(data as StudentProfile);
          return data as StudentProfile;
        } else {
          // If query failed due to network error, do not wipe existing loaded profile
          if (!error) {
            setProfile(null);
          }
          return profileRef.current;
        }
      } catch (e) {
        console.error('Failed to fetch student profile:', e);
        return profileRef.current;
      } finally {
        inFlightProfileFetch.current.delete(userId);
      }
    })();

    inFlightProfileFetch.current.set(userId, fetchPromise);
    return fetchPromise;
  }, []);

  useEffect(() => {
    isMountedRef.current = true;

    const unsubscribeExpiry = onSessionExpired(async (reason) => {
      if (reason === 'EXPIRED') {
        clearCachedDashboardData();
        clearNotificationCenterCache();
        try {
          await cleanupSessionNotifications({ timeoutMs: 2000 });
        } catch {
          // Non-blocking
        }
        try {
          await supabase.auth.signOut();
        } catch {
          // silent
        }
        if (isMountedRef.current) {
          setUser(null);
          setSession(null);
          setProfile(null);
          setDeactivatedInfo(null);
          setSuspendedInfo(null);
        }
      } else if (reason === 'LOGOUT') {
        if (isMountedRef.current) {
          setUser(null);
          setSession(null);
          setProfile(null);
          setDeactivatedInfo(null);
          setSuspendedInfo(null);
        }
      }
    });

    // 1. Authoritative onAuthStateChange listener registered for the lifetime of AuthProvider
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, newSession) => {
      if (!isMountedRef.current) return;

      if (event === 'SIGNED_OUT') {
        try {
          sessionStorage.removeItem(RECOVERY_STORAGE_KEY);
        } catch {
          // silent
        }
        setIsRecoverySession(false);
        setSession(null);
        setUser(null);
        setProfile(null);
        setDeactivatedInfo(null);
        setSuspendedInfo(null);
        setIsLoading(false);
        return;
      }

      if (event === 'TOKEN_REFRESHED') {
        if (newSession?.user && isSessionValid()) {
          setSession(newSession);
          setUser(newSession.user);
        }
        setIsLoading(false);
        return;
      }

      if (event === 'SIGNED_IN') {
        if (newSession?.user) {
          if (!isSessionValid()) {
            startSession({ role: 'STUDENT' });
          }
          // If already authenticated with the same user and profile loaded, update session without triggering full page reload
          if (userRef.current?.id === newSession.user.id && profileRef.current) {
            setSession(newSession);
            setUser(newSession.user);
            setIsLoading(false);
            return;
          }
          const [statusCheck, userProfile] = await Promise.all([
            checkAccountStatus(newSession.user),
            fetchProfile(newSession.user.id)
          ]);
          if (!isMountedRef.current) return;
          if (!statusCheck?.deactivated) {
            setSession(newSession);
            setUser(newSession.user);
            setProfile(userProfile);
          }
        }
        setIsLoading(false);
        return;
      }

      if (event === 'INITIAL_SESSION') {
        if (newSession?.user && isSessionValid()) {
          const [statusCheck, userProfile] = await Promise.all([
            checkAccountStatus(newSession.user),
            fetchProfile(newSession.user.id)
          ]);
          if (!isMountedRef.current) return;
          if (!statusCheck?.deactivated) {
            setSession(newSession);
            setUser(newSession.user);
            setProfile(userProfile);
          }
        }
        setIsLoading(false);
        return;
      }

      if (event === 'PASSWORD_RECOVERY') {
        try {
          sessionStorage.setItem(RECOVERY_STORAGE_KEY, 'true');
        } catch {
          // silent
        }
        setIsRecoverySession(true);
        if (newSession?.user) {
          setSession(newSession);
          setUser(newSession.user);
        }
        setIsLoading(false);
        return;
      }
    });

    // 2. Initial session bootstrap
    async function bootstrap() {
      try {
        const sessionStatus = await initSessionLifecycle();
        if (!isMountedRef.current) return;

        if (sessionStatus.reason === 'EXPIRED') {
          triggerExpiry('EXPIRED');
          return;
        }

        if (sessionStatus.isAuthenticated && sessionStatus.marker) {
          const { data: { session: currentSession } } = await supabase.auth.getSession();
          if (!isMountedRef.current) return;

          if (currentSession?.user && isSessionValid()) {
            const currentPath = typeof window !== 'undefined' ? window.location.pathname : '/dashboard';
            const [statusCheck, userProfile] = await Promise.all([
              checkAccountStatus(currentSession.user),
              fetchProfile(currentSession.user.id),
              preloadTargetPageComponent(currentPath),
              preloadTargetPageData(currentPath, currentSession.user.id)
            ]);

            if (!isMountedRef.current) return;

            if (statusCheck?.deactivated) {
              setIsLoading(false);
              return;
            }

            setSession(currentSession);
            setUser(currentSession.user);
            setProfile(userProfile);
            setIsLoading(false);
            return;
          }
        }

        // Clean unauthenticated startup (preserve in-flight recovery/OAuth flow)
        if (sessionStatus.reason !== 'OAUTH_IN_FLIGHT' && sessionStatus.reason !== 'RECOVERY_IN_FLIGHT' && !isRecoverySessionActive()) {
          setUser(null);
          setSession(null);
          setProfile(null);
          setDeactivatedInfo(null);
          setSuspendedInfo(null);
        } else if (sessionStatus.reason === 'RECOVERY_IN_FLIGHT' || isRecoverySessionActive()) {
          setIsRecoverySession(true);
          const { data: { session: recoverySession } } = await supabase.auth.getSession();
          if (recoverySession?.user) {
            setSession(recoverySession);
            setUser(recoverySession.user);
          }
        }
        setIsLoading(false);
      } catch (err) {
        console.warn('Student auth bootstrap notice:', err);
        if (isMountedRef.current) {
          setUser(null);
          setSession(null);
          setIsLoading(false);
        }
      }
    }

    bootstrap();

    return () => {
      isMountedRef.current = false;
      unsubscribeExpiry();
      subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, pass: string, targetRoute = '/dashboard') => {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password: pass,
      });
      if (error) {
        return { error };
      }
      if (data.user && data.session) {
        setIsAuthTransitioning(true);
        try {
          // Concurrently execute account status check, profile load, and target page preparation
          const [statusCheck, userProf] = await Promise.all([
            checkAccountStatus(data.user),
            fetchProfile(data.user.id),
            preloadTargetPageComponent(targetRoute),
            preloadTargetPageData(targetRoute, data.user.id)
          ]);

          if (statusCheck?.error) {
            return { error: statusCheck.error };
          }
          if (statusCheck?.deactivated) {
            return { error: null, deactivated: true };
          }
          if (statusCheck?.suspended) {
            return { error: null, suspended: true };
          }

          startSession({ role: 'STUDENT' });
          setSession(data.session);
          setUser(data.user);
          setProfile(userProf);

          if (!userProf) {
            return { error: null, incomplete: true };
          }
        } finally {
          setIsAuthTransitioning(false);
        }
      }
      return { error: null };
    } catch (err: any) {
      setIsAuthTransitioning(false);
      return { error: err };
    }
  }, [checkAccountStatus, fetchProfile]);

  const reactivateAccount = useCallback(async (email: string) => {
    try {
      const { data, error } = await supabase.rpc('student_reactivate_account', {
        p_email: email.trim()
      });

      if (error) throw error;
      if (data && !data.success) {
        throw new Error(data.message || 'Failed to reactivate account.');
      }

      setDeactivatedInfo(null);
      const activeUser = userRef.current;
      if (activeUser) {
        await fetchProfile(activeUser.id);
      }
      return { error: null };
    } catch (err: any) {
      return { error: err };
    }
  }, [fetchProfile]);

  const clearDeactivatedInfo = useCallback(() => {
    setDeactivatedInfo(null);
  }, []);

  const clearSuspendedInfo = useCallback(() => {
    setSuspendedInfo(null);
  }, []);

  const submitUnsuspensionRequest = useCallback(async (message: string) => {
    try {
      const { data, error } = await supabase.rpc('student_submit_unsuspension_request', {
        p_message: message.trim()
      });

      if (error) throw error;
      if (data && !data.success) {
        throw new Error(data.message || 'Failed to submit unsuspension request.');
      }

      const activeUser = userRef.current;
      if (activeUser) {
        await checkAccountStatus(activeUser);
      }
      return { success: true, message: data?.message };
    } catch (err: any) {
      return { success: false, error: err };
    }
  }, [checkAccountStatus]);

  const refreshAccountStatus = useCallback(async () => {
    const activeUser = userRef.current;
    if (activeUser) {
      await checkAccountStatus(activeUser);
    }
  }, [checkAccountStatus]);

  const signUp = useCallback(async (email: string, pass: string, profileData: Omit<StudentProfile, 'user_id'>, targetRoute = '/dashboard') => {
    try {
      const cleanEmail = email.trim().toLowerCase();
      
      // 1. Atomically create student account and profile via student-signup Edge Function
      const { data, error } = await supabase.functions.invoke('student-signup', {
        body: {
          email: cleanEmail,
          password: pass,
          full_name: profileData.full_name.trim(),
          roll_number: profileData.roll_number.trim().toUpperCase(),
          college: profileData.college.trim(),
          department: profileData.department.trim(),
          other_department: profileData.department === 'OTHER' ? profileData.other_department?.trim() || null : null,
          year_of_study: profileData.year_of_study,
          phone: profileData.phone.trim(),
          privacy_acknowledged: Boolean(profileData.privacy_acknowledged_at || (profileData as any).privacy_acknowledged),
          privacy_notice_version: profileData.privacy_notice_version || CURRENT_PRIVACY_NOTICE_VERSION,
        }
      });

      if (error) {
        let message = 'Failed to create student account';
        if (error.context && typeof error.context.json === 'function') {
          try {
            const body = await error.context.json();
            if (body?.error?.message) message = body.error.message;
          } catch {
            // fallback
          }
        } else if (error instanceof Error) {
          message = error.message;
        }
        return { error: new Error(message) };
      }

      if (!data?.success) {
        return { error: new Error(data?.error?.message || 'Failed to create student account') };
      }

      // 2. Sign in to establish active authenticated session and prepare target page
      return await signIn(cleanEmail, pass, targetRoute);
    } catch (err: any) {
      return { error: err };
    }
  }, [signIn]);

  const signOut = useCallback(async () => {
    clearCachedDashboardData();
    clearNotificationCenterCache();
    try {
      await cleanupSessionNotifications({ timeoutMs: 2000 });
    } catch {
      // Non-blocking: cleanup failure never hangs logout
    }
    endSession();
    try {
      sessionStorage.removeItem(RECOVERY_STORAGE_KEY);
    } catch {
      // silent
    }
    setIsRecoverySession(false);
    try {
      await supabase.auth.signOut();
    } catch {
      // silent
    }
    setUser(null);
    setSession(null);
    setProfile(null);
    setDeactivatedInfo(null);
    setSuspendedInfo(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    const activeUser = userRef.current;
    if (activeUser) {
      const [userRes] = await Promise.all([
        supabase.auth.getUser().catch(() => null),
        fetchProfile(activeUser.id),
      ]);
      const freshUser = userRes?.data?.user;
      if (freshUser && isMountedRef.current) {
        setUser(freshUser);
      }
    }
  }, [fetchProfile]);

  const completeProfile = useCallback(async (profileData: {
    full_name: string;
    roll_number: string;
    college: string;
    department: string;
    other_department?: string | null;
    year_of_study: number;
    phone: string;
    section: string;
    other_section?: string | null;
    privacy_acknowledged?: boolean;
    privacy_notice_version?: string;
  }): Promise<{ success: boolean; error: Error | null; code?: string; message?: string }> => {
    try {
      const cleanSection = profileData.section ? profileData.section.trim().toUpperCase() : '';
      const cleanOtherSection = cleanSection === 'OTHER' ? profileData.other_section?.trim() || null : null;
      const rpcPayload: Record<string, any> = {
        p_full_name: profileData.full_name.trim(),
        p_roll_number: profileData.roll_number.trim().toUpperCase(),
        p_college: profileData.college.trim(),
        p_department: profileData.department.trim(),
        p_other_department: profileData.department === 'OTHER' ? profileData.other_department?.trim() || null : null,
        p_year_of_study: Number(profileData.year_of_study),
        p_phone: profileData.phone.trim(),
        p_section: cleanSection || null,
        p_other_section: cleanOtherSection || null,
        p_privacy_acknowledged: Boolean(profileData.privacy_acknowledged),
        p_privacy_notice_version: profileData.privacy_notice_version || CURRENT_PRIVACY_NOTICE_VERSION,
      };
      const { data, error } = await supabase.rpc('student_complete_profile', rpcPayload);

      if (error) {
        return { success: false, error: new Error(error.message || 'Profile completion failed') };
      }

      if (data && !data.success) {
        return {
          success: false,
          error: new Error(data.message || 'Profile completion failed'),
          code: data.code,
          message: data.message,
        };
      }

      const activeUser = userRef.current;
      if (activeUser) {
        await fetchProfile(activeUser.id);
      }

      return { success: true, error: null };
    } catch (err: any) {
      return { success: false, error: err };
    }
  }, [fetchProfile]);

  const assignInitialSection = useCallback(async (
    section: string,
    other_section?: string | null
  ): Promise<{ success: boolean; error: Error | null; code?: string; message?: string }> => {
    try {
      const cleanSection = section ? section.trim().toUpperCase() : '';
      const cleanOtherSection = cleanSection === 'OTHER' ? other_section?.trim() || null : null;
      
      const rpcPayload = {
        p_section: cleanSection,
        p_other_section: cleanOtherSection || null,
      };

      const { data, error } = await supabase.rpc('student_assign_initial_section', rpcPayload);

      if (error) {
        return { success: false, error: new Error(error.message || 'Failed to assign section.') };
      }

      if (data && !data.success) {
        return {
          success: false,
          error: new Error(data.message || 'Failed to assign section.'),
          code: data.code,
          message: data.message,
        };
      }

      const activeUser = userRef.current;
      if (activeUser) {
        await fetchProfile(activeUser.id);
      }

      return { success: true, error: null, message: data?.message };
    } catch (err: any) {
      return { success: false, error: err };
    }
  }, [fetchProfile]);

  const authValue = useMemo<AuthContextType>(
    () => ({
      user,
      session,
      profile,
      deactivatedInfo,
      suspendedInfo,
      isLoading,
      isAuthTransitioning,
      isRecoverySession,
      signIn,
      signUp,
      signOut,
      refreshProfile,
      clearDeactivatedInfo,
      clearSuspendedInfo,
      reactivateAccount,
      submitUnsuspensionRequest,
      refreshAccountStatus,
      completeProfile,
      assignInitialSection,
    }),
    [
      user,
      session,
      profile,
      deactivatedInfo,
      suspendedInfo,
      isLoading,
      isAuthTransitioning,
      isRecoverySession,
      signIn,
      signUp,
      signOut,
      refreshProfile,
      clearDeactivatedInfo,
      clearSuspendedInfo,
      reactivateAccount,
      submitUnsuspensionRequest,
      refreshAccountStatus,
      completeProfile,
      assignInitialSection,
    ]
  );

  return (
    <AuthContext.Provider value={authValue}>
      <SessionExpiryNotice />
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
