import { useState, useEffect, useMemo } from 'react';
import {
  X,
  Search,
  Download,
  CheckCircle2,
  XCircle,
  MinusCircle,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ShieldAlert,
  HelpCircle,
} from 'lucide-react';
import { assessmentService } from '@kits-eos/shared';
import type { QuestionResponseDetails, QuestionResponseDetailStudent } from '@kits-eos/shared';

function downloadCsvFile(content: string, filename: string) {
  const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface QuestionResponsesModalProps {
  isOpen: boolean;
  onClose: () => void;
  assessmentId: string;
  questionId: string;
  questionNumber: number;
  questionText: string;
  questionType?: string;
  points?: number;
  initialTab?: 'CORRECT' | 'WRONG' | 'SKIPPED';
  coordinatorToken?: string;
  answersReleased?: boolean;
  filterOptionId?: string;
  filterOptionText?: string;
}

const ITEMS_PER_PAGE = 10;

export function QuestionResponsesModal({
  isOpen,
  onClose,
  assessmentId,
  questionId,
  questionNumber,
  questionText,
  questionType,
  points,
  initialTab = 'CORRECT',
  coordinatorToken,
  answersReleased = true,
  filterOptionId,
  filterOptionText,
}: QuestionResponsesModalProps) {
  const [activeTab, setActiveTab] = useState<'CORRECT' | 'WRONG' | 'SKIPPED'>(initialTab);
  const [searchQuery, setSearchQuery] = useState(filterOptionText || '');
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<QuestionResponseDetails | null>(null);

  // Sync initial tab whenever modal opens
  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setSearchQuery(filterOptionText || '');
      setCurrentPage(1);
      setError(null);
    }
  }, [isOpen, initialTab, questionId, filterOptionText]);

  // Fetch response details from authorized RPC
  useEffect(() => {
    if (!isOpen || !assessmentId || !questionId) return;

    let isMounted = true;
    const fetchDetails = async () => {
      if (!answersReleased) {
        setError(
          'Confidentiality Protected: Student responses and correctness remain confidential until the assessment has officially closed and the scheduled end time has elapsed.'
        );
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const res = await assessmentService.getQuestionResponseDetails(
          assessmentId,
          questionId,
          coordinatorToken || undefined
        );

        if (!isMounted) return;

        if (res.error) {
          const errMsg = res.error.message || String(res.error);
          if (errMsg.includes('confidential') || errMsg.includes('42501')) {
            setError(
              'Confidentiality Protected: Student responses and correctness remain confidential until the assessment has officially closed and the scheduled end time has elapsed.'
            );
          } else {
            setError(errMsg);
          }
        } else if (res.data) {
          setDetails(res.data);
        }
      } catch (err: any) {
        if (!isMounted) return;
        setError(err.message || 'Failed to fetch student response details.');
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchDetails();

    return () => {
      isMounted = false;
    };
  }, [isOpen, assessmentId, questionId, coordinatorToken, answersReleased]);

  const correctAnswerKey = useMemo(() => {
    if (!details) return '';
    return (
      (details as any).correct_answer_text ||
      details.correct_responses?.[0]?.correct_answer_text ||
      details.wrong_responses?.[0]?.correct_answer_text ||
      ''
    );
  }, [details]);

  // Reset page on tab or search change
  const handleTabChange = (tab: 'CORRECT' | 'WRONG' | 'SKIPPED') => {
    setActiveTab(tab);
    setCurrentPage(1);
  };

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(e.target.value);
    setCurrentPage(1);
  };

  // Filter current tab list with deduplication
  const currentList: QuestionResponseDetailStudent[] = useMemo(() => {
    if (!details) return [];
    let rawList: QuestionResponseDetailStudent[] = [];
    if (activeTab === 'CORRECT') rawList = details.correct_responses || [];
    else if (activeTab === 'WRONG') rawList = details.wrong_responses || [];
    else rawList = details.skipped_responses || [];

    // Deduplicate candidates by unique attempt_id, student_id, or roll_number
    const seen = new Set<string>();
    const deduped: QuestionResponseDetailStudent[] = [];
    for (const item of rawList) {
      const key = item.attempt_id || item.student_id || item.roll_number;
      if (key && !seen.has(key)) {
        seen.add(key);
        deduped.push(item);
      } else if (!key) {
        deduped.push(item);
      }
    }
    return deduped;
  }, [details, activeTab]);

  const filteredList = useMemo(() => {
    let list = currentList;
    if (filterOptionId) {
      list = list.filter(
        (s) =>
          s.selected_option_id === filterOptionId ||
          (s.selected_option_ids && s.selected_option_ids.includes(filterOptionId))
      );
    }
    const q = searchQuery.toLowerCase().trim();
    if (!q) return list;
    return list.filter(
      (s) =>
        s.student_name.toLowerCase().includes(q) ||
        s.roll_number.toLowerCase().includes(q) ||
        (s.department && s.department.toLowerCase().includes(q)) ||
        (s.college && s.college.toLowerCase().includes(q)) ||
        (s.selected_option_text && s.selected_option_text.toLowerCase().includes(q))
    );
  }, [currentList, searchQuery, filterOptionId]);

  // Pagination calculation
  const totalItems = filteredList.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / ITEMS_PER_PAGE));
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const paginatedList = useMemo(() => {
    return filteredList.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [filteredList, startIndex]);

  // Export CSV handler
  const handleExportCsv = () => {
    if (!details) return;
    const tabName = activeTab === 'CORRECT' ? 'Correct' : activeTab === 'WRONG' ? 'Incorrect' : 'Unanswered';
    const rows = [
      ['Student Name', 'Roll Number', 'College', 'Department', 'Attempt Status', 'Selected Answer', 'Correct Answer', 'Response Time (s)', 'Marks Awarded'],
      ...filteredList.map((s) => [
        `"${(s.student_name || '').replace(/"/g, '""')}"`,
        `"${(s.roll_number || '').replace(/"/g, '""')}"`,
        `"${(s.college || '').replace(/"/g, '""')}"`,
        `"${(s.department || '').replace(/"/g, '""')}"`,
        `"${(s.attempt_status || '').replace(/"/g, '""')}"`,
        `"${(s.selected_option_text || (activeTab === 'SKIPPED' ? (s.is_reached ? 'Skipped (Reached)' : 'Not Reached') : '')).replace(/"/g, '""')}"`,
        `"${(s.correct_answer_text || correctAnswerKey || '').replace(/"/g, '""')}"`,
        String(s.response_time_seconds ?? ''),
        String(s.marks_awarded ?? 0),
      ]),
    ];
    const csvContent = rows.map((r) => r.join(',')).join('\n');
    downloadCsvFile(csvContent, `Question_${questionNumber}_${tabName}_Responses.csv`);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="question-modal-title"
    >
      <div className="bg-white rounded-3xl max-w-4xl w-full p-5 sm:p-6 shadow-2xl border border-gray-200 space-y-4 max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95 duration-200">
        {/* Modal Header */}
        <div className="flex items-start justify-between pb-3 border-b border-gray-100 gap-4">
          <div className="space-y-1.5 flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-lg bg-[#C8102E] text-white font-bold font-mono text-xs shadow-xs">
                Question #{questionNumber}
              </span>
              {questionType && (
                <span className="px-2.5 py-0.5 rounded-lg bg-gray-100 text-gray-700 font-bold text-xs uppercase">
                  {questionType.replace('_', ' ')}
                </span>
              )}
              {points !== undefined && (
                <span className="px-2.5 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 font-bold text-xs border border-emerald-200 font-mono">
                  {points} {points === 1 ? 'Mark' : 'Marks'}
                </span>
              )}
              <span
                className={`px-2.5 py-0.5 rounded-lg font-bold text-xs border ${
                  activeTab === 'CORRECT'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : activeTab === 'WRONG'
                    ? 'bg-red-50 text-red-800 border-red-200'
                    : 'bg-slate-100 text-slate-700 border-slate-300'
                }`}
              >
                Viewing {activeTab === 'CORRECT' ? 'Correct' : activeTab === 'WRONG' ? 'Incorrect' : 'Unanswered'} Candidates ({totalItems})
              </span>
              {correctAnswerKey && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200 text-xs font-semibold truncate max-w-xs sm:max-w-md">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                  <span className="truncate">Key: {correctAnswerKey}</span>
                </span>
              )}
            </div>
            <h3 id="question-modal-title" className="text-sm sm:text-base font-bold text-gray-900 line-clamp-2 leading-snug">
              {questionText}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-700 rounded-xl hover:bg-gray-100 transition flex-shrink-0 cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Confidentiality Warning or General Error */}
        {error && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-start space-x-3 text-amber-900 text-xs sm:text-sm">
            <ShieldAlert className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-bold">Confidentiality Protected</p>
              <p className="mt-0.5 text-amber-800 leading-relaxed">{error}</p>
            </div>
          </div>
        )}

        {/* Tab Controls, Search & Export */}
        {!error && (
          <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3">
            {/* Interactive Tab Switcher */}
            <div className="flex space-x-1 p-1 bg-gray-100 rounded-xl flex-shrink-0">
              <button
                type="button"
                onClick={() => handleTabChange('CORRECT')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer ${
                  activeTab === 'CORRECT'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-gray-600 hover:text-gray-900 hover:bg-gray-200/60'
                }`}
                aria-pressed={activeTab === 'CORRECT'}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Correct</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                    activeTab === 'CORRECT' ? 'bg-white/25 text-white' : 'bg-gray-200 text-gray-700'
                  }`}
                >
                  {details?.correct_responses?.length ?? 0}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleTabChange('WRONG')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer ${
                  activeTab === 'WRONG'
                    ? 'bg-[#C8102E] text-white shadow-xs'
                    : 'text-gray-600 hover:text-gray-900 hover:bg-gray-200/60'
                }`}
                aria-pressed={activeTab === 'WRONG'}
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Incorrect</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                    activeTab === 'WRONG' ? 'bg-white/25 text-white' : 'bg-gray-200 text-gray-700'
                  }`}
                >
                  {details?.wrong_responses?.length ?? 0}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleTabChange('SKIPPED')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer ${
                  activeTab === 'SKIPPED'
                    ? 'bg-gray-800 text-white shadow-xs'
                    : 'text-gray-600 hover:text-gray-900 hover:bg-gray-200/60'
                }`}
                aria-pressed={activeTab === 'SKIPPED'}
              >
                <MinusCircle className="w-3.5 h-3.5" />
                <span>Unanswered</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                    activeTab === 'SKIPPED' ? 'bg-white/25 text-white' : 'bg-gray-200 text-gray-700'
                  }`}
                >
                  {details?.skipped_responses?.length ?? 0}
                </span>
              </button>
            </div>

            {/* Search Input & Export Button */}
            <div className="flex items-center space-x-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-gray-400" />
                <input
                  type="text"
                  placeholder="Search student, roll, dept..."
                  value={searchQuery}
                  onChange={handleSearchChange}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-1 focus:ring-kits-blue"
                  aria-label="Filter students in current tab"
                />
              </div>
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={filteredList.length === 0}
                className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 disabled:opacity-40 text-gray-800 text-xs font-bold rounded-xl transition flex items-center space-x-1 border border-gray-300 flex-shrink-0 cursor-pointer"
                title="Export filtered student response list to CSV"
              >
                <Download className="w-3.5 h-3.5 text-gray-600" />
                <span className="hidden sm:inline">Export</span>
              </button>
            </div>
          </div>
        )}

        {/* Table Content Roster */}
        <div className="overflow-y-auto flex-1 border border-gray-200 rounded-2xl min-h-[220px]">
          {loading ? (
            <div className="py-20 text-center text-xs text-gray-400 flex flex-col items-center justify-center">
              <RefreshCw className="w-6 h-6 animate-spin text-[#C8102E] mb-2" />
              <span>Loading candidate responses...</span>
            </div>
          ) : error ? null : paginatedList.length === 0 ? (
            <div className="py-20 text-center text-xs text-gray-400 flex flex-col items-center justify-center space-y-2">
              <HelpCircle className="w-8 h-8 text-gray-300" />
              <p className="font-semibold text-gray-500">
                {searchQuery ? 'No students match your search criteria.' : 'No student responses in this category.'}
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50/90 border-b border-gray-200 text-gray-600 font-bold uppercase text-[10px] sticky top-0 backdrop-blur-xs">
                <tr>
                  <th className="py-2.5 px-3">Candidate</th>
                  <th className="py-2.5 px-3">Roll Number</th>
                  <th className="py-2.5 px-3">Department / College</th>
                  <th className="py-2.5 px-3">
                    {activeTab === 'SKIPPED' ? 'Status / Reach' : 'Submitted Choice'}
                  </th>
                  <th className="py-2.5 px-3">Result</th>
                  <th className="py-2.5 px-3">Response Time</th>
                  <th className="py-2.5 px-3 text-right">Marks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {paginatedList.map((item, idx) => (
                  <tr key={`${item.roll_number || item.student_id || idx}-${idx}`} className="hover:bg-gray-50/70 transition">
                    <td className="py-2.5 px-3 font-semibold text-gray-900">{item.student_name}</td>
                    <td className="py-2.5 px-3 font-mono text-gray-600 font-semibold">{item.roll_number}</td>
                    <td className="py-2.5 px-3 text-gray-500">
                      {item.department || 'N/A'}{item.college ? ` • ${item.college}` : ''}
                    </td>
                    <td className="py-2.5 px-3">
                      {activeTab === 'SKIPPED' ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {item.attempt_status && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              {item.attempt_status}
                            </span>
                          )}
                          {item.is_reached ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                              Skipped (Reached)
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-50 text-slate-500 border border-slate-200">
                              Not Reached
                            </span>
                          )}
                        </div>
                      ) : (
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold max-w-[220px] truncate ${
                            activeTab === 'CORRECT'
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-red-50 text-red-800 border border-red-200'
                          }`}
                          title={item.selected_option_text}
                        >
                          {item.selected_option_letter ? `${item.selected_option_letter}: ` : ''}
                          {item.selected_option_text || '—'}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      {activeTab === 'CORRECT' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Correct
                        </span>
                      ) : activeTab === 'WRONG' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-700">
                          <XCircle className="w-3.5 h-3.5" /> Incorrect
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-gray-500">
                          <MinusCircle className="w-3.5 h-3.5" /> Unanswered
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-gray-600 text-xs">
                      {item.response_time_seconds ? `${item.response_time_seconds}s` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-gray-900">
                      {item.marks_awarded ?? 0} pts
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Modal Footer with Pagination and Count Summary */}
        {!error && !loading && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-2 border-t border-gray-100 text-xs">
            <div className="text-gray-500 font-medium text-center sm:text-left">
              Showing <span className="font-bold text-gray-900">{totalItems > 0 ? startIndex + 1 : 0}</span> to{' '}
              <span className="font-bold text-gray-900">{Math.min(startIndex + ITEMS_PER_PAGE, totalItems)}</span> of{' '}
              <span className="font-bold text-gray-900">{totalItems}</span> students
              {searchQuery && ` (filtered from ${currentList.length})`}
            </div>

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="flex items-center space-x-1.5">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="px-2 font-mono font-bold text-gray-700">
                  Page {currentPage} of {totalPages}
                </div>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                  aria-label="Next page"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default QuestionResponsesModal;
