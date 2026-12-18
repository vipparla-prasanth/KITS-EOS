import { useState, useEffect } from 'react';
import { supabase } from '@kits-eos/shared/src/api/client';
import { PageHeader } from '../../components/ui/PageHeader';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorState } from '../../components/ui/ErrorState';
import { 
  ShieldCheck, 
  Search, 
  CheckCircle2, 
  AlertCircle, 
  ExternalLink,
  User,
  AlertTriangle,
  Plus,
  Clock,
  History,
  Users,
  CheckCircle,
  X,
  Loader2
} from 'lucide-react';
import type { PrivacyRequest, PrivacyRequestStatus } from '@kits-eos/shared/src/types/models';
import { INSTITUTIONAL_POLICY_CATALOG } from '@kits-eos/shared';

interface EnrichedPrivacyRequest extends PrivacyRequest {
  user_email?: string;
  student_name?: string;
  student_roll?: string;
  student_dept?: string;
}

interface PrivacyNoticePublication {
  id: string;
  version: string;
  effective_date: string;
  summary: string;
  is_current: boolean;
  published_at: string;
}

interface AdminPrivacyStats {
  current_version: string;
  total_students: number;
  current_ack_count: number;
  awaiting_count: number;
  ack_percentage: number;
  version_breakdown: Array<{ version: string; count: number }>;
  recent_acks: Array<{ acknowledged_at: string; version: string }>;
  publications: PrivacyNoticePublication[];
}

export function PrivacyManagement() {
  const [requests, setRequests] = useState<EnrichedPrivacyRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Stats
  const [stats, setStats] = useState({
    total: 0,
    pending: 0,
    underReview: 0,
    completed: 0,
    totalStudents: 0,
    acknowledgedCount: 0,
    v4Count: 0,
    v1Count: 0,
    unacknowledgedCount: 0
  });

  // Filters & Tabs
  const [activeTab, setActiveTab] = useState<'REQUESTS' | 'GOVERNANCE' | 'CATEGORIES' | 'AUDIT'>('REQUESTS');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  // Resolution Modal
  const [activeRequest, setActiveRequest] = useState<EnrichedPrivacyRequest | null>(null);
  const [targetStatus, setTargetStatus] = useState<PrivacyRequestStatus>('COMPLETED');
  const [adminNotes, setAdminNotes] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Privacy / Security Audit Logs
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [isLoadingAudit, setIsLoadingAudit] = useState(false);

  // Live Admin Privacy Notice Version & Acknowledgement Metrics
  const [adminPrivacyStats, setAdminPrivacyStats] = useState<AdminPrivacyStats | null>(null);
  const [isLoadingAdminStats, setIsLoadingAdminStats] = useState(false);
  const [adminStatsError, setAdminStatsError] = useState<string | null>(null);

  // Publish New Version Modal State
  const [isPublishModalOpen, setIsPublishModalOpen] = useState(false);
  const [publishForm, setPublishForm] = useState({
    version: '',
    effectiveDate: '',
    summary: '',
    content: ''
  });
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  const fetchAdminStats = async () => {
    try {
      setIsLoadingAdminStats(true);
      setAdminStatsError(null);
      const { data, error: rpcErr } = await supabase.rpc('get_admin_privacy_notice_stats');
      if (rpcErr) throw rpcErr;
      if (data?.success) {
        setAdminPrivacyStats(data);
      } else if (data?.error) {
        setAdminStatsError(data.error);
      }
    } catch (err: any) {
      console.error('Failed to load admin privacy stats:', err);
      setAdminStatsError(err.message || 'Failed to load privacy notice statistics.');
    } finally {
      setIsLoadingAdminStats(false);
    }
  };

  const handleOpenPublishModal = async () => {
    setPublishError(null);
    try {
      const { data } = await supabase.rpc('get_current_privacy_notice_version');
      setPublishForm({
        version: '',
        effectiveDate: 'Academic Year 2026–2027 (Version 4.1)',
        summary: 'Updated institutional student privacy notice for KITS-EOS central event operations.',
        content: data?.content || ''
      });
    } catch {
      setPublishForm({
        version: '',
        effectiveDate: 'Academic Year 2026–2027 (Version 4.1)',
        summary: 'Updated institutional student privacy notice.',
        content: ''
      });
    }
    setIsPublishModalOpen(true);
  };

  const handlePublishVersionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publishForm.version.trim() || !publishForm.effectiveDate.trim()) {
      setPublishError('Version identifier and Effective Date are required.');
      return;
    }

    try {
      setIsPublishing(true);
      setPublishError(null);

      const { data, error: pubErr } = await supabase.rpc('admin_publish_privacy_notice', {
        p_version: publishForm.version.trim(),
        p_effective_date: publishForm.effectiveDate.trim(),
        p_summary: publishForm.summary.trim(),
        p_content: publishForm.content.trim()
      });

      if (pubErr) throw pubErr;
      if (!data?.success) throw new Error(data?.error || 'Failed to publish privacy notice version.');

      setActionSuccess(`Privacy Notice Version ${publishForm.version.trim()} published successfully. Acknowledgement is now mandatory for students.`);
      setIsPublishModalOpen(false);
      await Promise.all([fetchAdminStats(), fetchPrivacyData()]);
      setTimeout(() => setActionSuccess(null), 5000);
    } catch (err: any) {
      console.error('Failed to publish privacy notice:', err);
      setPublishError(err.message || 'Failed to publish new version.');
    } finally {
      setIsPublishing(false);
    }
  };

  const fetchPrivacyData = async () => {
    try {
      setIsLoading(true);
      setError(null);

      // 1. Fetch privacy requests
      const { data: reqData, error: reqErr } = await supabase
        .from('privacy_requests')
        .select('*')
        .order('created_at', { ascending: false });

      if (reqErr) throw reqErr;

      // 2. Fetch student profiles and emails to enrich
      const userIds = Array.from(new Set((reqData || []).map(r => r.user_id)));
      let studentMap: Record<string, any> = {};
      let userMap: Record<string, string> = {};

      if (userIds.length > 0) {
        const [profilesRes, usersRes] = await Promise.all([
          supabase.from('student_profiles').select('user_id, full_name, roll_number, department').in('user_id', userIds),
          supabase.from('users').select('id, email').in('id', userIds)
        ]);

        if (profilesRes.data) {
          profilesRes.data.forEach(p => {
            studentMap[p.user_id] = p;
          });
        }
        if (usersRes.data) {
          usersRes.data.forEach(u => {
            userMap[u.id] = u.email;
          });
        }
      }

      const enriched: EnrichedPrivacyRequest[] = (reqData || []).map(r => ({
        ...r,
        user_email: userMap[r.user_id] || 'Unknown',
        student_name: studentMap[r.user_id]?.full_name || 'Student',
        student_roll: studentMap[r.user_id]?.roll_number || 'N/A',
        student_dept: studentMap[r.user_id]?.department || 'N/A'
      }));

      setRequests(enriched);

      // 3. Calculate statistics
      const pendingCount = enriched.filter(r => r.status === 'PENDING').length;
      const underReviewCount = enriched.filter(r => r.status === 'UNDER_REVIEW').length;
      const completedCount = enriched.filter(r => r.status === 'COMPLETED').length;

      // 4. Fetch student acknowledgement counts and version breakdown
      const { data: allStudents } = await supabase
        .from('student_profiles')
        .select('user_id, privacy_acknowledged_at, privacy_notice_version');

      const totalStudents = allStudents?.length || 0;
      const acknowledgedCount = allStudents?.filter(s => Boolean(s.privacy_acknowledged_at)).length || 0;
      const v4Count = allStudents?.filter(s => s.privacy_notice_version === '4.0').length || 0;
      const v1Count = allStudents?.filter(s => s.privacy_notice_version === '1.0' || (!s.privacy_notice_version && Boolean(s.privacy_acknowledged_at))).length || 0;
      const unacknowledgedCount = allStudents?.filter(s => !s.privacy_acknowledged_at).length || 0;

      setStats({
        total: enriched.length,
        pending: pendingCount,
        underReview: underReviewCount,
        completed: completedCount,
        totalStudents,
        acknowledgedCount,
        v4Count,
        v1Count,
        unacknowledgedCount
      });

    } catch (err: any) {
      console.error('Failed to load privacy management data:', err);
      setError(err.message || 'Failed to load privacy requests.');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchAuditLogs = async () => {
    try {
      setIsLoadingAudit(true);
      const { data, error: logErr } = await supabase
        .from('audit_logs')
        .select('*')
        .or('action.ilike.%PRIVACY%,action.ilike.%SECURITY%,action.ilike.%DELETE%')
        .order('created_at', { ascending: false })
        .limit(40);

      if (logErr) throw logErr;
      setAuditLogs(data || []);
    } catch (err) {
      console.error('Failed to load audit logs:', err);
    } finally {
      setIsLoadingAudit(false);
    }
  };

  useEffect(() => {
    fetchPrivacyData();
    fetchAdminStats();
  }, []);

  useEffect(() => {
    if (activeTab === 'AUDIT') {
      fetchAuditLogs();
    } else if (activeTab === 'GOVERNANCE') {
      fetchAdminStats();
    }
  }, [activeTab]);

  const handleOpenResolutionModal = (req: EnrichedPrivacyRequest) => {
    setActiveRequest(req);
    setTargetStatus(req.status === 'PENDING' ? 'UNDER_REVIEW' : req.status);
    setAdminNotes(req.admin_notes || '');
    setModalError(null);
  };

  const handleSaveResolution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRequest) return;

    try {
      setIsUpdating(true);
      setModalError(null);

      const { data, error: rpcErr } = await supabase.rpc('admin_update_privacy_request', {
        p_request_id: activeRequest.id,
        p_status: targetStatus,
        p_admin_notes: adminNotes.trim() || null
      });

      if (rpcErr) throw rpcErr;
      if (!data?.success) throw new Error(data?.error || 'Failed to update privacy request.');

      setActionSuccess(`Privacy request status updated to ${targetStatus}.`);
      setActiveRequest(null);
      await fetchPrivacyData();
      setTimeout(() => setActionSuccess(null), 4000);
    } catch (err: any) {
      console.error('Failed to update privacy request:', err);
      setModalError(err.message || 'Failed to update request.');
    } finally {
      setIsUpdating(false);
    }
  };

  const filteredRequests = requests.filter(req => {
    const matchesStatus = statusFilter === 'ALL' || req.status === statusFilter;
    const matchesType = typeFilter === 'ALL' || req.request_type === typeFilter;
    const term = searchTerm.toLowerCase().trim();
    const matchesSearch = !term || 
      req.student_name?.toLowerCase().includes(term) ||
      req.student_roll?.toLowerCase().includes(term) ||
      req.user_email?.toLowerCase().includes(term) ||
      req.description.toLowerCase().includes(term);

    return matchesStatus && matchesType && matchesSearch;
  });

  return (
    <div className="space-y-6">
      {/* 1. Page Header */}
      <PageHeader
        title="Privacy & Data Protection"
        description="Institutional governance aligned with India's Digital Personal Data Protection Act, 2023 (DPDP Act) and Version 4.0 Institutional Legal Framework."
        action={
          <div className="flex items-center gap-2">
            <a
              href="/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-300 bg-white text-xs font-bold text-gray-700 hover:bg-gray-50 transition shadow-2xs"
            >
              <span>Terms (v4.0)</span>
              <ExternalLink className="h-3.5 w-3.5 text-gray-400" />
            </a>
            <a
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-300 bg-white text-xs font-bold text-gray-700 hover:bg-gray-50 transition shadow-2xs"
            >
              <span>Privacy (v4.0)</span>
              <ExternalLink className="h-3.5 w-3.5 text-gray-400" />
            </a>
          </div>
        }
      />

      {/* 2. Success/Error Alerts */}
      {actionSuccess && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{actionSuccess}</span>
          </div>
          <button onClick={() => setActionSuccess(null)} className="text-emerald-600 hover:text-emerald-800">✕</button>
        </div>
      )}

      {/* 3. Metrics Overview Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-gray-200 shadow-2xs space-y-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-gray-400">Total Requests</span>
          <div className="text-2xl font-black text-gray-900">{stats.total}</div>
          <p className="text-[11px] text-gray-500">Submitted privacy inquiries</p>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-gray-200 shadow-2xs space-y-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-amber-600">Pending Action</span>
          <div className="text-2xl font-black text-amber-600">{stats.pending}</div>
          <p className="text-[11px] text-gray-500">Awaiting administrator review</p>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-gray-200 shadow-2xs space-y-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-blue-600">Under Review</span>
          <div className="text-2xl font-black text-blue-600">{stats.underReview}</div>
          <p className="text-[11px] text-gray-500">In institutional evaluation</p>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-gray-200 shadow-2xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-600">Notice Acknowledgement</span>
            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 bg-emerald-50 text-emerald-700 rounded border border-emerald-200">
              v{adminPrivacyStats?.current_version || '4.0'}
            </span>
          </div>
          <div className="text-2xl font-black text-emerald-600">
            {adminPrivacyStats?.current_ack_count ?? 0} <span className="text-xs text-gray-400 font-normal">/ {adminPrivacyStats?.total_students ?? stats.totalStudents}</span>
          </div>
          <p className="text-[11px] text-gray-500">
            {adminPrivacyStats ? `${adminPrivacyStats.ack_percentage}% acknowledged (v${adminPrivacyStats.current_version})` : 'Calculating...'}
          </p>
        </div>
      </div>

      {/* 4. Tab Navigation Strip */}
      <div className="flex border-b border-gray-200 gap-2 overflow-x-auto text-xs font-bold">
        <button
          type="button"
          onClick={() => setActiveTab('REQUESTS')}
          className={`pb-3 px-3 transition-colors cursor-pointer border-b-2 whitespace-nowrap ${
            activeTab === 'REQUESTS'
              ? 'border-kits-red text-kits-red font-black'
              : 'border-transparent text-gray-500 hover:text-gray-900'
          }`}
        >
          Privacy Requests ({requests.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('GOVERNANCE')}
          className={`pb-3 px-3 transition-colors cursor-pointer border-b-2 whitespace-nowrap ${
            activeTab === 'GOVERNANCE'
              ? 'border-kits-red text-kits-red font-black'
              : 'border-transparent text-gray-500 hover:text-gray-900'
          }`}
        >
          Notice & Grievance Governance
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('CATEGORIES')}
          className={`pb-3 px-3 transition-colors cursor-pointer border-b-2 whitespace-nowrap ${
            activeTab === 'CATEGORIES'
              ? 'border-kits-red text-kits-red font-black'
              : 'border-transparent text-gray-500 hover:text-gray-900'
          }`}
        >
          Personal Data Matrix
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('AUDIT')}
          className={`pb-3 px-3 transition-colors cursor-pointer border-b-2 whitespace-nowrap ${
            activeTab === 'AUDIT'
              ? 'border-kits-red text-kits-red font-black'
              : 'border-transparent text-gray-500 hover:text-gray-900'
          }`}
        >
          Security & Privacy Audit Logs
        </button>
      </div>

      {/* TAB 1: PRIVACY REQUESTS WORKFLOW */}
      {activeTab === 'REQUESTS' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-2xs flex flex-col sm:flex-row gap-3 items-center justify-between">
            <div className="relative w-full sm:w-80">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by student, roll no, or details..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-1 focus:ring-kits-blue focus:border-kits-blue"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-gray-300 rounded-xl bg-white text-gray-700 font-semibold"
              >
                <option value="ALL">All Statuses</option>
                <option value="PENDING">Pending</option>
                <option value="UNDER_REVIEW">Under Review</option>
                <option value="COMPLETED">Completed</option>
                <option value="REJECTED">Rejected</option>
              </select>

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-gray-300 rounded-xl bg-white text-gray-700 font-semibold"
              >
                <option value="ALL">All Request Types</option>
                <option value="DATA_ACCESS">Data Access</option>
                <option value="DATA_CORRECTION">Data Correction</option>
                <option value="DATA_DELETION">Data Deletion Review</option>
                <option value="DATA_PORTABILITY">Data Portability</option>
                <option value="OTHER">Other Inquiries</option>
              </select>
            </div>
          </div>

          {/* Requests Table */}
          {isLoading ? (
            <LoadingState message="Loading privacy requests..." />
          ) : error ? (
            <ErrorState message={error} onRetry={fetchPrivacyData} />
          ) : filteredRequests.length === 0 ? (
            <div className="p-12 text-center bg-white rounded-2xl border border-dashed border-gray-200 text-xs text-gray-400">
              No privacy requests matching the selected filters.
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-2xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-gray-50 border-b border-gray-200 text-[10px] font-black uppercase tracking-wider text-gray-500">
                    <tr>
                      <th className="p-4">Student</th>
                      <th className="p-4">Type</th>
                      <th className="p-4">Description</th>
                      <th className="p-4">Status</th>
                      <th className="p-4">Submitted</th>
                      <th className="p-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 font-medium text-gray-700">
                    {filteredRequests.map(req => (
                      <tr key={req.id} className="hover:bg-gray-50/50 transition">
                        <td className="p-4">
                          <div className="font-bold text-gray-900">{req.student_name}</div>
                          <div className="text-[11px] font-mono text-gray-500">{req.student_roll}</div>
                          <div className="text-[10px] text-gray-400 truncate max-w-xs">{req.user_email}</div>
                        </td>

                        <td className="p-4 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-gray-100 text-gray-800">
                            {req.request_type.replace('_', ' ')}
                          </span>
                        </td>

                        <td className="p-4 max-w-md">
                          <p className="line-clamp-2 text-gray-800">{req.description}</p>
                          {req.admin_notes && (
                            <p className="text-[10px] text-blue-700 font-medium mt-1">
                              <strong>Note:</strong> {req.admin_notes}
                            </p>
                          )}
                        </td>

                        <td className="p-4 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                            req.status === 'COMPLETED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : req.status === 'UNDER_REVIEW'
                              ? 'bg-blue-100 text-blue-800'
                              : req.status === 'REJECTED'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}>
                            {req.status.replace('_', ' ')}
                          </span>
                        </td>

                        <td className="p-4 whitespace-nowrap text-gray-500 text-[11px]">
                          {new Date(req.created_at).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric'
                          })}
                        </td>

                        <td className="p-4 whitespace-nowrap text-right">
                          <button
                            type="button"
                            onClick={() => handleOpenResolutionModal(req)}
                            className="px-3 py-1.5 rounded-lg border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-50 active:scale-95 transition cursor-pointer"
                          >
                            Review & Update
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: NOTICE & GRIEVANCE GOVERNANCE */}
      {activeTab === 'GOVERNANCE' && (
        <div className="space-y-6">
          {/* Institutional Legal Ratification & Mandatory Enforcement Alert */}
          <div className="p-4 rounded-2xl bg-emerald-50/80 border border-emerald-200 text-emerald-950 flex items-start gap-3">
            <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs">
              <div className="font-black text-emerald-950 uppercase tracking-wider text-[11px] flex items-center gap-2">
                <span>Version {adminPrivacyStats?.current_version || '4.0'} Release Status: Active & Enforced</span>
                <span className="px-2 py-0.2 rounded-full bg-emerald-200 text-emerald-900 font-mono text-[10px]">
                  MANDATORY ACTIVE
                </span>
              </div>
              <p className="leading-relaxed text-emerald-900">
                The KITS-EOS Student Privacy Notice is active. Mandatory Privacy Notice review and version-based re-acknowledgement is active (<code className="px-1 py-0.5 bg-emerald-100 rounded text-[11px] font-mono">IS_MANDATORY_REACCEPTANCE_ACTIVE = true</code>). 
                Students who have not acknowledged the current published version (<span className="font-bold">v{adminPrivacyStats?.current_version || '4.0'}</span>) are immediately presented with a mandatory, non-dismissible review modal upon login or visiting protected sections.
              </p>
            </div>
          </div>

          {/* Privacy Notice Publication & Live Metrics Section */}
          <div className="bg-white p-6 rounded-3xl border border-gray-200 shadow-2xs space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-2xl bg-blue-50 text-kits-blue border border-blue-200 flex items-center justify-center shrink-0">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-black text-gray-900 tracking-tight">
                      Privacy Notice Governance & Versioning
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-100 text-kits-blue font-mono">
                      v{adminPrivacyStats?.current_version || '4.0'} Active
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Real-time student acknowledgement telemetry and institutional version publishing.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 self-start sm:self-auto">
                {isLoadingAdminStats && (
                  <div className="flex items-center gap-1.5 text-xs text-gray-400 font-medium">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-kits-blue" />
                    <span>Syncing...</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleOpenPublishModal}
                  className="btn-liquid btn-primary-blue inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-white shadow-sm hover:shadow transition cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>Publish New Version</span>
                </button>
              </div>
            </div>

            {adminStatsError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                <span>{adminStatsError}</span>
              </div>
            )}

            {/* 4 Live Metrics Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-1">
                <div className="flex items-center justify-between text-gray-400">
                  <span className="text-[10px] font-black uppercase tracking-wider">Total Active Students</span>
                  <Users className="h-3.5 w-3.5 text-gray-400" />
                </div>
                <div className="text-2xl font-black text-gray-900">
                  {adminPrivacyStats?.total_students ?? stats.totalStudents}
                </div>
                <p className="text-[11px] text-gray-500">Enrolled student profiles</p>
              </div>

              <div className="bg-emerald-50/60 p-4 rounded-2xl border border-emerald-200/80 space-y-1">
                <div className="flex items-center justify-between text-emerald-600">
                  <span className="text-[10px] font-black uppercase tracking-wider">Acknowledged Current</span>
                  <CheckCircle className="h-3.5 w-3.5 text-emerald-600" />
                </div>
                <div className="text-2xl font-black text-emerald-700">
                  {adminPrivacyStats?.current_ack_count ?? 0}
                </div>
                <p className="text-[11px] text-emerald-600 font-medium">
                  Verified on v{adminPrivacyStats?.current_version || '4.0'}
                </p>
              </div>

              <div className="bg-amber-50/60 p-4 rounded-2xl border border-amber-200/80 space-y-1">
                <div className="flex items-center justify-between text-amber-600">
                  <span className="text-[10px] font-black uppercase tracking-wider">Awaiting Review</span>
                  <Clock className="h-3.5 w-3.5 text-amber-600" />
                </div>
                <div className="text-2xl font-black text-amber-700">
                  {adminPrivacyStats?.awaiting_count ?? stats.totalStudents}
                </div>
                <p className="text-[11px] text-amber-600 font-medium">Mandatory popup on next login</p>
              </div>

              <div className="bg-blue-50/60 p-4 rounded-2xl border border-blue-200/80 space-y-1">
                <div className="flex items-center justify-between text-blue-600">
                  <span className="text-[10px] font-black uppercase tracking-wider">Acknowledgement Rate</span>
                  <span className="text-xs font-mono font-bold text-blue-700">
                    {adminPrivacyStats?.ack_percentage ?? 0}%
                  </span>
                </div>
                <div className="text-2xl font-black text-blue-800">
                  {adminPrivacyStats?.ack_percentage ?? 0}%
                </div>
                <div className="w-full bg-blue-100 rounded-full h-1.5 overflow-hidden mt-1">
                  <div
                    className="bg-kits-blue h-1.5 rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.max(0, adminPrivacyStats?.ack_percentage ?? 0))}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Publication History & Anonymized Recent Acknowledgements Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
              {/* Publication History */}
              <div className="border border-gray-200 rounded-2xl p-4 bg-gray-50/50 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-gray-200">
                  <div className="flex items-center gap-2">
                    <History className="h-4 w-4 text-kits-blue" />
                    <h4 className="text-xs font-black uppercase tracking-wider text-gray-800">
                      Publication History
                    </h4>
                  </div>
                  <span className="text-[10px] text-gray-400 font-mono">
                    {adminPrivacyStats?.publications?.length || 1} versions
                  </span>
                </div>

                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {(adminPrivacyStats?.publications || []).map((pub) => (
                    <div
                      key={pub.id}
                      className={`p-3 rounded-xl border text-xs space-y-1 transition ${
                        pub.is_current
                          ? 'bg-white border-blue-300 shadow-2xs ring-1 ring-blue-100'
                          : 'bg-white/70 border-gray-200 opacity-80'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-gray-900">Version {pub.version}</span>
                          {pub.is_current ? (
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-300">
                              Active / Current
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-gray-100 text-gray-600">
                              Archived
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-gray-400">
                          {new Date(pub.published_at).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric'
                          })}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-600 line-clamp-1">{pub.summary || pub.effective_date}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Anonymized Recent Acknowledgements Stream */}
              <div className="border border-gray-200 rounded-2xl p-4 bg-gray-50/50 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-gray-200">
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-emerald-600" />
                    <h4 className="text-xs font-black uppercase tracking-wider text-gray-800">
                      Latest Acknowledgement Timestamps (Anonymized)
                    </h4>
                  </div>
                  <span className="text-[10px] text-gray-400 font-mono">Non-PII View</span>
                </div>

                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {!adminPrivacyStats?.recent_acks || adminPrivacyStats.recent_acks.length === 0 ? (
                    <div className="p-6 text-center text-xs text-gray-400 italic">
                      No acknowledgements recorded yet for the active version.
                    </div>
                  ) : (
                    adminPrivacyStats.recent_acks.map((ack, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 bg-white rounded-xl border border-gray-100 flex items-center justify-between text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <CheckCircle className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                          <span className="font-semibold text-gray-800 text-[11px]">
                            Student acknowledgement verified
                          </span>
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-blue-50 text-blue-700">
                            v{ack.version || adminPrivacyStats?.current_version || '4.0'}
                          </span>
                        </div>
                        <span className="text-[10px] text-gray-400 font-mono">
                          {new Date(ack.acknowledged_at).toLocaleString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit'
                          })}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Institutional Documents Suite Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {Object.values(INSTITUTIONAL_POLICY_CATALOG).map((doc) => (
              <div key={doc.id} className="bg-white p-5 rounded-2xl border border-gray-200 shadow-2xs space-y-3 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-blue-50 text-blue-700 font-mono">
                      v{doc.version}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                      Draft / Pending
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-gray-900">{doc.shortTitle}</h4>
                  <p className="text-[11px] text-gray-600 line-clamp-3 leading-relaxed">
                    {doc.summary}
                  </p>
                </div>

                <div className="pt-3 border-t border-gray-100 space-y-2 text-[11px]">
                  <div className="flex justify-between text-gray-500">
                    <span>Sections:</span>
                    <span className="font-bold text-gray-900">{doc.sectionCount} Structured Sections</span>
                  </div>
                  <div className="flex justify-between text-gray-500">
                    <span>Effective:</span>
                    <span className="font-medium text-gray-700">{doc.effectiveDate}</span>
                  </div>
                  <a
                    href={doc.id === 'TERMS_AND_CONDITIONS' ? '/terms' : '/privacy'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl border border-gray-300 bg-gray-50 hover:bg-gray-100 text-xs font-bold text-gray-700 transition"
                  >
                    <span>Inspect Document</span>
                    <ExternalLink className="h-3 w-3 text-gray-400" />
                  </a>
                </div>
              </div>
            ))}
          </div>

          {/* Governance Context & Consent Distribution */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Consent Versioning & Distribution */}
            <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-2xs space-y-4">
              <div className="flex items-center gap-2 border-b border-gray-100 pb-3">
                <ShieldCheck className="h-5 w-5 text-kits-blue" />
                <h3 className="text-sm font-black text-gray-900 tracking-tight">
                  Student Consent Versioning Distribution
                </h3>
              </div>

              <div className="space-y-3 text-xs text-gray-700">
                <div className="flex justify-between py-1 border-b border-gray-100">
                  <span className="text-gray-500">Current Standard Version</span>
                  <span className="font-mono font-bold text-gray-900">Version 4.0</span>
                </div>
                <div className="flex justify-between py-1 border-b border-gray-100">
                  <span className="text-gray-500">Version 4.0 Acknowledged</span>
                  <span className="font-mono font-bold text-emerald-700">
                    {stats.v4Count} <span className="font-normal text-gray-400">({stats.totalStudents > 0 ? Math.round((stats.v4Count / stats.totalStudents) * 100) : 0}%)</span>
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-gray-100">
                  <span className="text-gray-500">Version 1.0 Historical Records</span>
                  <span className="font-mono font-bold text-blue-700">
                    {stats.v1Count} <span className="font-normal text-gray-400">(Preserved in Audit Log)</span>
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-gray-100">
                  <span className="text-gray-500">Pending Initial Acknowledgement</span>
                  <span className="font-mono font-bold text-amber-600">
                    {stats.unacknowledgedCount} <span className="font-normal text-gray-400">(Uncompleted profiles)</span>
                  </span>
                </div>
              </div>

              <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-100 text-[11px] text-blue-950 leading-relaxed">
                <strong>Non-Destructive Versioning Policy:</strong> Historical consent records (e.g., v1.0) are preserved indefinitely in <code className="font-mono text-blue-800">public.audit_logs</code>. Existing students are never retroactively overwritten or falsely stamped as having accepted Version 4.0.
              </div>
            </div>

            {/* Institutional Grievance Officer & Statutory Details */}
            <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-2xs space-y-4">
              <div className="flex items-center gap-2 border-b border-gray-100 pb-3">
                <User className="h-5 w-5 text-kits-red" />
                <h3 className="text-sm font-black text-gray-900 tracking-tight">
                  Institutional Grievance Officer & Legal Framework
                </h3>
              </div>

              <div className="space-y-3 text-xs text-gray-700">
                <div className="flex justify-between py-1 border-b border-gray-100">
                  <span className="text-gray-500">Responsible Cell</span>
                  <span className="font-bold text-gray-900">KITS-EOS Central Event Operations Cell</span>
                </div>
                <div className="flex justify-between py-1 border-b border-gray-100">
                  <span className="text-gray-500">Host Institution</span>
                  <span className="font-bold text-gray-900">KITS Akshar Institute of Technology (Autonomous)</span>
                </div>
                <div className="flex justify-between py-1 border-b border-gray-100">
                  <span className="text-gray-500">Operating Society</span>
                  <span className="font-bold text-gray-900">Krishnasai Educational Society (Reg: 487/2007)</span>
                </div>
                <div className="flex justify-between py-1 border-b border-gray-100">
                  <span className="text-gray-500">Designated DPO Nominee</span>
                  <span className="font-bold text-amber-700">[Pending Formal Council Ratification]</span>
                </div>
                <div className="flex justify-between py-1 border-b border-gray-100">
                  <span className="text-gray-500">Primary Grievance Redressal</span>
                  <span className="font-bold text-gray-900">In-App Privacy Request System</span>
                </div>
              </div>

              <div className="p-3 bg-amber-50/60 rounded-xl border border-amber-200 text-[11px] text-amber-950 leading-relaxed">
                <strong>Statutory Compliance Note:</strong> In accordance with India's DPDPA 2023 principles, fictitious or unverified personal phone numbers are strictly prohibited. Inquiries are handled securely through the student portal grievance queue with 30-day statutory resolution tracking.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PERSONAL DATA MATRIX */}
      {activeTab === 'CATEGORIES' && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-2xs overflow-hidden">
          <div className="p-4 border-b border-gray-100">
            <h3 className="text-sm font-black text-gray-900 tracking-tight">
              Documented Personal Data Inventory & Retention Policy (Version 4.0)
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Comprehensive inventory of collected personal data categories, operational purposes, role-based access scopes, and statutory retention baselines.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 border-b border-gray-200 text-[10px] font-black uppercase tracking-wider text-gray-500">
                <tr>
                  <th className="p-4">Data Category</th>
                  <th className="p-4">Collected Fields</th>
                  <th className="p-4">Operational Purpose</th>
                  <th className="p-4">Access Scope</th>
                  <th className="p-4">Retention Baseline</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-gray-700">
                <tr>
                  <td className="p-4 font-bold text-gray-900">Student Identity</td>
                  <td className="p-4 text-gray-600">Full Name, Roll Number, College, Department, Year</td>
                  <td className="p-4">Participant authentication, eligibility validation</td>
                  <td className="p-4">Student (own), Assigned Coordinator, Admin</td>
                  <td className="p-4 text-gray-500">Active academic enrollment</td>
                </tr>
                <tr>
                  <td className="p-4 font-bold text-gray-900">Contact Details</td>
                  <td className="p-4 text-gray-600">10-digit Indian Mobile Number, Email Address</td>
                  <td className="p-4">Event alerts, emergency contact, WhatsApp fallback</td>
                  <td className="p-4">Student (own), Assigned Coordinator, Admin</td>
                  <td className="p-4 text-gray-500">Active event lifecycle</td>
                </tr>
                <tr>
                  <td className="p-4 font-bold text-gray-900">Registrations & Teams</td>
                  <td className="p-4 text-gray-600">Team Name, Sub-event, Role, Leader flag</td>
                  <td className="p-4">Competition scheduling, category quota management</td>
                  <td className="p-4">Student (own), Assigned Coordinator, Admin</td>
                  <td className="p-4 text-gray-500">Institutional event records</td>
                </tr>
                <tr>
                  <td className="p-4 font-bold text-gray-900">Attendance Records</td>
                  <td className="p-4 text-gray-600">Venue check-in timestamp, Coordinator stamp, QR digest</td>
                  <td className="p-4">Physical verification, certificate eligibility</td>
                  <td className="p-4">Student (own), Assigned Coordinator, Admin</td>
                  <td className="p-4 text-gray-500">Institutional accreditation audit (NAAC)</td>
                </tr>
                <tr>
                  <td className="p-4 font-bold text-gray-900">Assessment Telemetry & Results</td>
                  <td className="p-4 text-gray-600">MCQ responses, speed bonuses, tab switch counters, full-screen violations, termination log</td>
                  <td className="p-4">Scoring, live leaderboard ranking, fair play enforcement, integrity review</td>
                  <td className="p-4">Student (score & ranking; answer key withheld until release), Coordinator, Admin</td>
                  <td className="p-4 text-gray-500">Academic event cycle & institutional audit</td>
                </tr>
                <tr>
                  <td className="p-4 font-bold text-gray-900">Account Security & Replacement</td>
                  <td className="p-4 text-gray-600">Previous email, approved new email, confirmation timestamp, approval ID</td>
                  <td className="p-4">Identity continuity, fraud prevention, in-app email migration without OTP reliance</td>
                  <td className="p-4">Student (own request status), Administrator</td>
                  <td className="p-4 text-gray-500">Permanent security audit log</td>
                </tr>
                <tr>
                  <td className="p-4 font-bold text-gray-900">Digital Credentials</td>
                  <td className="p-4 text-gray-600">Certificate Verification Code (/verify/:code), student name, roll number, award tier</td>
                  <td className="p-4">Public authentication of merit awards and participation credentials</td>
                  <td className="p-4">Public verification via unique cryptographic code</td>
                  <td className="p-4 text-gray-500">Permanent institutional registry</td>
                </tr>
                <tr>
                  <td className="p-4 font-bold text-gray-900">Payments & Accounting</td>
                  <td className="p-4 text-gray-600">Amount, Payment Method (UPI/COD), Reference ID, receipt screenshot</td>
                  <td className="p-4">Fee reconciliation, financial audits</td>
                  <td className="p-4">Student (own), Admin</td>
                  <td className="p-4 text-gray-500">Statutory accounting period</td>
                </tr>
                <tr>
                  <td className="p-4 font-bold text-gray-900">Uploaded Documents</td>
                  <td className="p-4 text-gray-600">Abstract files, PPTs, verification attachments</td>
                  <td className="p-4">Sub-event prerequisite evaluation</td>
                  <td className="p-4">Student (own), Assigned Coordinator (300s signed URL), Admin</td>
                  <td className="p-4 text-gray-500">Defined institutional competition period</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: SECURITY & PRIVACY AUDIT LOGS */}
      {activeTab === 'AUDIT' && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-2xs overflow-hidden">
          <div className="p-4 border-b border-gray-100 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-black text-gray-900 tracking-tight">
                Security & Privacy Audit Trail
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Authoritative event log for privacy acknowledgements, exports, and administrator reviews.
              </p>
            </div>
            <button
              onClick={fetchAuditLogs}
              className="text-xs font-bold text-kits-blue hover:underline cursor-pointer"
            >
              Refresh Logs
            </button>
          </div>

          {isLoadingAudit ? (
            <div className="p-8 text-center text-xs text-gray-400">Loading audit trail...</div>
          ) : auditLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-gray-400">No recent security or privacy events recorded.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 border-b border-gray-200 text-[10px] font-black uppercase tracking-wider text-gray-500">
                  <tr>
                    <th className="p-3">Timestamp</th>
                    <th className="p-3">Action</th>
                    <th className="p-3">Entity Type</th>
                    <th className="p-3">Entity ID</th>
                    <th className="p-3">Metadata</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 font-mono text-[11px] text-gray-700">
                  {auditLogs.map(log => (
                    <tr key={log.id} className="hover:bg-gray-50/50 transition">
                      <td className="p-3 whitespace-nowrap text-gray-500">
                        {new Date(log.created_at).toLocaleString('en-IN')}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-800">
                          {log.action}
                        </span>
                      </td>
                      <td className="p-3 text-gray-600">{log.entity_type}</td>
                      <td className="p-3 text-gray-400 truncate max-w-xs">{log.entity_id}</td>
                      <td className="p-3 text-gray-600 font-sans text-xs truncate max-w-md">
                        {JSON.stringify(log.metadata || {})}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* RESOLUTION MODAL */}
      {activeRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-3xl border border-gray-200 max-w-lg w-full p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-sm font-black text-gray-900 tracking-tight">
                Review Privacy Request
              </h3>
              <button
                type="button"
                onClick={() => setActiveRequest(null)}
                className="text-gray-400 hover:text-gray-600 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            {modalError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            {/* Student Context Card */}
            <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="font-bold text-gray-900">{activeRequest.student_name}</span>
                <span className="font-mono text-gray-600">{activeRequest.student_roll}</span>
              </div>
              <div className="text-[11px] text-gray-500">{activeRequest.user_email} • {activeRequest.student_dept}</div>
            </div>

            {/* Request Details */}
            <div className="space-y-1">
              <div className="text-[10px] font-black uppercase tracking-wider text-gray-400">
                Request Details ({activeRequest.request_type})
              </div>
              <p className="p-3 bg-white border border-gray-200 rounded-xl text-xs text-gray-800 leading-relaxed">
                {activeRequest.description}
              </p>
            </div>

            <form onSubmit={handleSaveResolution} className="space-y-4 text-xs font-semibold text-gray-700">
              <div>
                <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-600 mb-1">
                  Update Request Status <span className="text-red-500">*</span>
                </label>
                <select
                  value={targetStatus}
                  onChange={(e) => setTargetStatus(e.target.value as PrivacyRequestStatus)}
                  className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-xs text-gray-900 bg-white focus:ring-1 focus:ring-kits-blue focus:border-kits-blue"
                >
                  <option value="UNDER_REVIEW">UNDER_REVIEW (Institutional investigation ongoing)</option>
                  <option value="COMPLETED">COMPLETED (Action resolved or verified)</option>
                  <option value="REJECTED">REJECTED (Request invalid or retention required)</option>
                  <option value="PENDING">PENDING (Reset to pending)</option>
                </select>
              </div>

              <div>
                <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-600 mb-1">
                  Institutional Resolution Notes
                </label>
                <textarea
                  rows={3}
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder="Enter resolution notes visible to the student..."
                  className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-xs text-gray-900 focus:ring-1 focus:ring-kits-blue focus:border-kits-blue"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveRequest(null)}
                  className="px-4 py-2.5 rounded-xl border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUpdating}
                  className="px-5 py-2.5 rounded-xl bg-kits-blue text-white text-xs font-bold hover:bg-blue-800 disabled:opacity-50 transition cursor-pointer"
                >
                  {isUpdating ? 'Saving...' : 'Save Resolution'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PUBLISH NEW PRIVACY NOTICE VERSION MODAL */}
      {isPublishModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl border border-gray-200 max-w-2xl w-full p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-blue-50 text-kits-blue flex items-center justify-center">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-gray-900 tracking-tight">
                    Publish New Privacy Notice Version
                  </h3>
                  <p className="text-[11px] text-gray-500">
                    Mandatory version activation across all student accounts.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPublishModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 transition cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Warning Banner */}
            <div className="p-3.5 bg-amber-50 rounded-2xl border border-amber-200 text-amber-950 text-xs flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Immediate Mandatory Acknowledgement Policy</p>
                <p className="text-[11px] text-amber-900 leading-relaxed">
                  Publishing this new version will immediately mark it as the current active version.
                  All students will be required to review and acknowledge this version on their next login or session.
                  Previous versions and historical student acknowledgement records remain permanently preserved in <code className="font-mono bg-amber-100 px-1 rounded">audit_logs</code>.
                </p>
              </div>
            </div>

            {publishError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                <span>{publishError}</span>
              </div>
            )}

            <form onSubmit={handlePublishVersionSubmit} className="space-y-3.5 text-xs font-semibold text-gray-700">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-600 mb-1">
                    Version Identifier <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., 4.1 or 5.0"
                    value={publishForm.version}
                    onChange={(e) => setPublishForm({ ...publishForm, version: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs text-gray-900 font-mono focus:ring-1 focus:ring-kits-blue focus:border-kits-blue"
                  />
                </div>

                <div>
                  <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-600 mb-1">
                    Effective Date Label <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Academic Year 2026–2027 (Version 4.1)"
                    value={publishForm.effectiveDate}
                    onChange={(e) => setPublishForm({ ...publishForm, effectiveDate: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs text-gray-900 focus:ring-1 focus:ring-kits-blue focus:border-kits-blue"
                  />
                </div>
              </div>

              <div>
                <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-600 mb-1">
                  Revision Summary / Changelog Note
                </label>
                <input
                  type="text"
                  placeholder="Brief explanation of policy updates or operational changes..."
                  value={publishForm.summary}
                  onChange={(e) => setPublishForm({ ...publishForm, summary: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs text-gray-900 focus:ring-1 focus:ring-kits-blue focus:border-kits-blue"
                />
              </div>

              <div>
                <label className="block uppercase text-[10px] font-extrabold tracking-wider text-gray-600 mb-1">
                  Complete Privacy Notice Document Text <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={8}
                  required
                  value={publishForm.content}
                  onChange={(e) => setPublishForm({ ...publishForm, content: e.target.value })}
                  placeholder="Enter full structured privacy notice text presented to students..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs text-gray-900 font-sans focus:ring-1 focus:ring-kits-blue focus:border-kits-blue leading-relaxed"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsPublishModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPublishing}
                  className="btn-liquid btn-primary-blue inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider text-white shadow hover:shadow-md disabled:opacity-50 transition cursor-pointer"
                >
                  {isPublishing ? (
                    <span>Publishing & Enforcing...</span>
                  ) : (
                    <>
                      <ShieldCheck className="h-4 w-4" />
                      <span>Publish & Enforce Version</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
