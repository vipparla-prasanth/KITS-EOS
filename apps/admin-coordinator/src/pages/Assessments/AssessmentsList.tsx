import { useEffect, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  GraduationCap,
  Plus,
  Search,
  Calendar,
  Clock,
  AlertCircle,
  Eye,
  RefreshCw,
  Trophy,
  Trash2,
  Radio,
  CheckCircle2,
  BarChart3,
  Building2,
  RotateCcw,
} from 'lucide-react';
import {
  assessmentService,
  formatTargetAudience,
  ALL_DEPARTMENTS_OPTION,
  ALL_YEARS_OPTION,
  ALL_SECTIONS_OPTION,
  ASSESSMENT_DEPARTMENTS,
  matchesCohortDepartment,
  matchesCohortYear,
  matchesCohortSection,
  type Assessment,
  type AssessmentStatus,
  EvalixLogo,
} from '@kits-eos/shared';
import { AssessmentDeleteModal } from '../../components/assessments/AssessmentDeleteModal';
import { getAdminAccessModeLabel } from '../../components/assessments/GuestValidationConfigPanel';
import { AudienceFilterBar, type AudienceFilterValues } from '../../components/assessments/AudienceFilterBar';

export function AssessmentsList() {
  const navigate = useNavigate();
  const location = useLocation();
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AssessmentStatus | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [cohortFilter, setCohortFilter] = useState<AudienceFilterValues>({
    department: 'ALL',
    year: 'ALL',
    section: 'ALL',
  });
  const [selectedAsmForDelete, setSelectedAsmForDelete] = useState<Assessment | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const loadAssessments = async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: err } = await assessmentService.getAdminAssessments();
      if (err) throw err;
      setAssessments(data || []);
    } catch (err: any) {
      console.error('Failed to load assessments:', err);
      setError(err.message || 'Unable to load assessments.');
    } finally {
      setLoading(false);
    }
  };

  const handleRestoreAssessment = async (asm: Assessment) => {
    if (!window.confirm(`Restore assessment "${asm.title}"? It will return to DRAFT or CLOSED status without losing questions, settings, attempts, or history.`)) {
      return;
    }
    setRestoringId(asm.id);
    setError(null);
    try {
      const { data, error: err } = await assessmentService.restoreAssessment(asm.id);
      if (err) throw err;
      setSuccessNotice(data?.message || `Assessment "${asm.title}" successfully restored to ${data?.status || 'manageable'} state.`);
      await loadAssessments();
    } catch (err: any) {
      console.error('Failed to restore assessment:', err);
      setError(err.message || 'Failed to restore assessment.');
    } finally {
      setRestoringId(null);
    }
  };

  useEffect(() => {
    loadAssessments();
  }, []);

  useEffect(() => {
    if ((location.state as any)?.notice) {
      setSuccessNotice((location.state as any).notice);
      window.history.replaceState({}, document.title);
    }
  }, [location.state]);

  const isArchived = (asm: Assessment) => asm.status === 'ARCHIVED' || Boolean((asm as any).is_deleted);

  const filteredAssessments = assessments.filter((asm) => {
    const matchesTab =
      activeTab === 'ALL'
        ? true
        : activeTab === 'ARCHIVED'
        ? isArchived(asm)
        : activeTab === 'DRAFT'
        ? asm.status === 'DRAFT' && !isArchived(asm)
        : activeTab === 'PUBLISHED'
        ? asm.status === 'PUBLISHED' && !isArchived(asm)
        : activeTab === 'CLOSED'
        ? asm.status === 'CLOSED' && !isArchived(asm)
        : false;

    const matchesSearch =
      searchQuery.trim() === '' ||
      asm.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      asm.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      asm.conducted_by?.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesCohort =
      (cohortFilter.department === 'ALL' ||
        asm.eligible_department === ALL_DEPARTMENTS_OPTION ||
        !asm.eligible_department ||
        matchesCohortDepartment(asm.eligible_department, cohortFilter.department)) &&
      (cohortFilter.year === 'ALL' ||
        asm.eligible_year === ALL_YEARS_OPTION ||
        !asm.eligible_year ||
        matchesCohortYear(asm.eligible_year, cohortFilter.year)) &&
      (cohortFilter.section === 'ALL' ||
        asm.eligible_section === ALL_SECTIONS_OPTION ||
        !asm.eligible_section ||
        (Array.isArray(asm.eligible_sections) &&
          asm.eligible_sections.some((s) => matchesCohortSection(s, cohortFilter.section))) ||
        matchesCohortSection(asm.eligible_section, cohortFilter.section));

    return matchesTab && matchesSearch && matchesCohort;
  });

  const getStatusBadge = (status: AssessmentStatus, isSoftDeleted?: boolean) => {
    if (isSoftDeleted || status === 'ARCHIVED') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700 border border-gray-300">
          {isSoftDeleted && status !== 'ARCHIVED' ? 'Archived (Soft Deleted)' : 'Archived'}
        </span>
      );
    }
    switch (status) {
      case 'DRAFT':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
            Draft
          </span>
        );
      case 'PUBLISHED':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1.5 animate-pulse" />
            Published
          </span>
        );
      case 'CLOSED':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
            Closed
          </span>
        );
      default:
        return null;
    }
  };

  // Metrics: Count all assessments across all tabs
  const totalCount = assessments.length;
  const publishedCount = assessments.filter((a) => a.status === 'PUBLISHED' && !isArchived(a)).length;
  const draftCount = assessments.filter((a) => a.status === 'DRAFT' && !isArchived(a)).length;
  const closedCount = assessments.filter((a) => a.status === 'CLOSED' && !isArchived(a)).length;
  const archivedCount = assessments.filter((a) => isArchived(a)).length;

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center space-x-3.5">
            <EvalixLogo size="lg" variant="emblem" shape="rounded" bordered />
            <div>
              <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Assessments & Examinations</h1>
              <p className="text-sm text-gray-500">
                Author, schedule, proctor, and review automated examinations on KITSA-EVALIX.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center space-x-3 w-full sm:w-auto">
          <button
            onClick={loadAssessments}
            className="p-2.5 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-xl transition border border-gray-200"
            title="Refresh Assessments"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <Link
            to="/admin/assessments/new"
            className="inline-flex items-center justify-center px-4 py-2.5 bg-kits-red text-white text-sm font-semibold rounded-xl hover:bg-kits-red/90 transition shadow-sm space-x-2"
          >
            <Plus className="w-4 h-4" />
            <span>Create Assessment</span>
          </Link>
        </div>
      </div>

      {successNotice && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-800 text-sm flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
            <span className="font-medium">{successNotice}</span>
          </div>
          <button
            onClick={() => setSuccessNotice(null)}
            className="text-emerald-700 hover:text-emerald-900 text-xs font-bold px-2 py-1 rounded-lg hover:bg-emerald-100/50"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-gray-200/80 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">Total Exams</p>
          <p className="text-3xl font-extrabold text-gray-900 mt-1">{totalCount}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-gray-200/80 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600">Active / Published</p>
          <p className="text-3xl font-extrabold text-emerald-600 mt-1">{publishedCount}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-gray-200/80 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-600">In Draft</p>
          <p className="text-3xl font-extrabold text-amber-600 mt-1">{draftCount}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-gray-200/80 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-600">Concluded</p>
          <p className="text-3xl font-extrabold text-blue-600 mt-1">{closedCount}</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-gray-200/80 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">Archived</p>
          <p className="text-3xl font-extrabold text-gray-600 mt-1">{archivedCount}</p>
        </div>
      </div>

      {/* Filter Tabs & Search */}
      <div className="bg-white rounded-2xl border border-gray-200/80 shadow-sm p-4 space-y-4">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex flex-wrap gap-1 p-1 bg-gray-100 rounded-xl">
            {(['ALL', 'DRAFT', 'PUBLISHED', 'CLOSED', 'ARCHIVED'] as const).map((tab) => {
              const count =
                tab === 'ALL'
                  ? totalCount
                  : tab === 'ARCHIVED'
                  ? archivedCount
                  : tab === 'PUBLISHED'
                  ? publishedCount
                  : tab === 'DRAFT'
                  ? draftCount
                  : closedCount;

              return (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center space-x-1.5 ${
                    activeTab === tab
                      ? 'bg-white text-gray-900 shadow-sm'
                      : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  <span>{tab === 'ALL' ? 'All Assessments' : tab.charAt(0) + tab.slice(1).toLowerCase()}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      activeTab === tab ? 'bg-gray-100 text-gray-800' : 'bg-gray-200/70 text-gray-600'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 absolute left-3 top-3 text-gray-400" />
            <input
              type="text"
              placeholder="Search assessments..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-kits-red/20 focus:border-kits-red transition"
            />
          </div>
        </div>

        {/* Dynamic Audience Filters (Phase 5) */}
        <AudienceFilterBar
          values={cohortFilter}
          onChange={setCohortFilter}
          data={assessments}
          departmentsList={[...ASSESSMENT_DEPARTMENTS]}
          totalFilteredCount={filteredAssessments.length}
          totalCount={assessments.length}
          compact
        />

        {error && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Assessment Cards List */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6" role="status" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="bg-white rounded-3xl border border-gray-200/90 p-6 shadow-2xs space-y-4 motion-safe:animate-pulse"
              >
                <div className="flex items-center justify-between">
                  <div className="h-6 w-24 bg-gray-200 rounded-lg" />
                  <div className="h-4 w-16 bg-gray-100 rounded-md" />
                </div>
                <div className="space-y-2">
                  <div className="h-5 w-3/4 bg-gray-200 rounded-lg" />
                  <div className="h-3.5 w-1/2 bg-gray-100 rounded-md" />
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2">
                  <div className="h-10 bg-gray-50 rounded-xl" />
                  <div className="h-10 bg-gray-50 rounded-xl" />
                  <div className="h-10 bg-gray-50 rounded-xl" />
                </div>
                <div className="pt-4 border-t border-gray-100 flex justify-between items-center">
                  <div className="h-4 w-28 bg-gray-100 rounded" />
                  <div className="h-8 w-24 bg-gray-200 rounded-xl" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredAssessments.length === 0 ? (
          <div className="py-16 text-center border-2 border-dashed border-gray-200 rounded-xl">
            <GraduationCap className="w-12 h-12 text-gray-300 mx-auto" />
            <h3 className="mt-3 text-base font-semibold text-gray-800">
              {activeTab === 'ARCHIVED' ? 'No Archived Assessments' : 'No assessments found'}
            </h3>
            <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
              {searchQuery
                ? 'Try adjusting your search filter.'
                : activeTab === 'ARCHIVED'
                ? 'Assessments with historical student records that are safely archived will appear here.'
                : 'Get started by creating your first student assessment.'}
            </p>
            {!searchQuery && activeTab !== 'ARCHIVED' && (
              <Link
                to="/admin/assessments/new"
                className="mt-4 inline-flex items-center px-4 py-2 bg-kits-red text-white text-xs font-semibold rounded-xl hover:bg-kits-red/90 transition"
              >
                <Plus className="w-3.5 h-3.5 mr-1.5" />
                Create New Assessment
              </Link>
            )}
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {filteredAssessments.map((asm) => (
              <div
                key={asm.id}
                onClick={() => navigate(`/admin/assessments/${asm.id}`)}
                className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-gray-50/70 p-3 rounded-xl transition cursor-pointer"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                    <h3 className="text-base font-bold text-gray-900 truncate hover:text-kits-red transition">
                      {asm.title}
                    </h3>
                    {getStatusBadge(asm.status, Boolean((asm as any).is_deleted))}
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gray-100 text-gray-700 border border-gray-200">
                      Rev {asm.current_revision_number || 1}
                    </span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        asm.access_mode === 'GUEST'
                          ? 'bg-blue-100 text-blue-800 border border-blue-200'
                          : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      }`}
                    >
                      {getAdminAccessModeLabel(asm.access_mode, asm.guest_validation_mode)}
                    </span>
                    {asm.has_draft_revision && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-300">
                        Draft Rev {(asm.current_revision_number || 1) + 1}
                      </span>
                    )}
                    {asm.include_in_global_leaderboard && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-purple-50 text-purple-700 border border-purple-200">
                        <Trophy className="w-3 h-3 mr-1" />
                        Global Leaderboard
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 line-clamp-1">
                    {asm.description || 'No description provided.'}
                  </p>
                  <div className="flex flex-wrap items-center text-xs text-gray-400 gap-x-4 gap-y-1 pt-1">
                    <span className="flex items-center">
                      <Clock className="w-3.5 h-3.5 mr-1" />
                      {asm.duration_minutes} Minutes
                    </span>
                    <span className="flex items-center">
                      <Calendar className="w-3.5 h-3.5 mr-1" />
                      {new Date(asm.start_time).toLocaleDateString()} — {new Date(asm.end_time).toLocaleDateString()}
                    </span>
                    <span className="flex items-center text-gray-600 font-medium">
                      Passing: {asm.passing_percentage}%
                    </span>
                    <span className="flex items-center text-gray-600 font-medium">
                      Questions: {asm.total_questions_count}
                    </span>
                    <span className="flex items-center text-gray-700 font-medium">
                      <GraduationCap className="w-3.5 h-3.5 mr-1 text-kits-red" />
                      {formatTargetAudience(asm).fullLabel}
                    </span>
                    {asm.conducted_by && (
                      <span className="flex items-center text-blue-700 font-medium">
                        <Building2 className="w-3.5 h-3.5 mr-1 text-blue-600" />
                        {asm.conducted_by}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center space-x-2 flex-shrink-0">
                  <Link
                    to={`/admin/assessments/${asm.id}/host`}
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center px-3 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-xs font-semibold rounded-xl transition space-x-1"
                    title="Launch Live Host Screen"
                  >
                    <Radio className="w-3.5 h-3.5 text-purple-600 animate-pulse" />
                    <span>Live Host</span>
                  </Link>

                  <Link
                    to={`/admin/assessments/${asm.id}/report`}
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-semibold rounded-xl transition space-x-1"
                    title="View Assessment Report & Analytics"
                  >
                    <BarChart3 className="w-3.5 h-3.5 text-blue-600" />
                    <span>Report</span>
                  </Link>

                  <Link
                    to={`/admin/assessments/${asm.id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center px-3.5 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-semibold rounded-xl transition space-x-1"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Manage Exam</span>
                  </Link>

                  {isArchived(asm) && (
                    <button
                      type="button"
                      disabled={restoringId === asm.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRestoreAssessment(asm);
                      }}
                      className="inline-flex items-center px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-semibold rounded-xl transition space-x-1.5 disabled:opacity-50 cursor-pointer shadow-2xs"
                      title="Restore Archived Assessment to Manageable State"
                    >
                      <RotateCcw className={`w-3.5 h-3.5 text-emerald-600 ${restoringId === asm.id ? 'animate-spin' : ''}`} />
                      <span>{restoringId === asm.id ? 'Restoring...' : 'Restore Assessment'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedAsmForDelete(asm);
                    }}
                    className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition"
                    title={isArchived(asm) ? 'Permanently Purge Assessment' : 'Delete or Archive Assessment'}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Delete / Archive Modal */}
      <AssessmentDeleteModal
        isOpen={selectedAsmForDelete !== null}
        onClose={() => setSelectedAsmForDelete(null)}
        assessment={selectedAsmForDelete}
        onSuccess={(action, message) => {
          setSuccessNotice(
            message ||
              (action === 'PERMANENTLY_DELETED'
                ? 'Assessment permanently deleted.'
                : 'Assessment archived because student records exist.')
          );
          loadAssessments();
        }}
      />
    </div>
  );
}
export default AssessmentsList;
