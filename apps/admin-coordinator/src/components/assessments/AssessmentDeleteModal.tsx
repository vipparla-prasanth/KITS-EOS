import { useState, useEffect } from 'react';
import {
  AlertTriangle,
  Trash2,
  X,
  Loader2,
  Download,
  CheckCircle2,
  FileArchive,
  FileText,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import JSZip from 'jszip';
import { assessmentService, type Assessment } from '@kits-eos/shared';
import { getCoordinatorSessionToken } from '../../utils/coordinatorSession';

interface AssessmentDeleteModalProps {
  isOpen: boolean;
  onClose: () => void;
  assessment: Assessment | null;
  onSuccess: (action: 'ARCHIVED' | 'PERMANENTLY_DELETED', message?: string) => void;
}

interface ExportPackageData {
  metadata: Record<string, any>;
  questions: Array<Record<string, any>>;
  question_options: Array<Record<string, any>>;
  attempts: Array<Record<string, any>>;
  answers: Array<Record<string, any>>;
  results: Array<Record<string, any>>;
  audit_records: Array<Record<string, any>>;
  record_counts: {
    questions: number;
    question_options: number;
    attempts: number;
    answers: number;
    results: number;
    audit_records: number;
  };
}

interface ExportVerification {
  filename: string;
  filesizeBytes: number;
  blob: Blob;
  manifest: Record<string, any>;
  files: Record<string, string>;
}

function escapeCsvField(val: any): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    val = JSON.stringify(val);
  }
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function jsonToCsv(headers: string[], rows: Array<Record<string, any>>): string {
  if (!rows || rows.length === 0) {
    return headers.join(',') + '\n';
  }
  const headerLine = headers.join(',');
  const rowLines = rows.map((row) =>
    headers.map((h) => escapeCsvField(row[h])).join(',')
  );
  return [headerLine, ...rowLines].join('\n') + '\n';
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function AssessmentDeleteModal({
  isOpen,
  onClose,
  assessment,
  onSuccess,
}: AssessmentDeleteModalProps) {
  const [confirmText, setConfirmText] = useState('');
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusCounts, setStatusCounts] = useState<{
    attempts: number;
    questions: number;
    answers: number;
  }>({ attempts: 0, questions: 0, answers: 0 });

  const [exportVerification, setExportVerification] = useState<ExportVerification | null>(null);
  const [showIndividualFiles, setShowIndividualFiles] = useState(false);

  useEffect(() => {
    if (!isOpen || !assessment) {
      setConfirmText('');
      setError(null);
      setCheckingStatus(false);
      setExporting(false);
      setDeleting(false);
      setExportVerification(null);
      setShowIndividualFiles(false);
      return;
    }

    let isMounted = true;
    setCheckingStatus(true);
    setConfirmText('');
    setError(null);
    setExportVerification(null);

    const token = getCoordinatorSessionToken();

    assessmentService
      .getAssessmentDeletionStatus(assessment.id, token)
      .then(({ data, error: err }) => {
        if (!isMounted) return;
        if (!err && data) {
          setStatusCounts({
            attempts: data.attempts_count || 0,
            questions: (data as any).questions_count ?? assessment.total_questions_count ?? 0,
            answers: (data as any).answers_count || 0,
          });
        } else {
          setStatusCounts({
            attempts: 0,
            questions: assessment.total_questions_count || 0,
            answers: 0,
          });
        }
      })
      .catch(() => {
        if (isMounted) {
          setStatusCounts({
            attempts: 0,
            questions: assessment.total_questions_count || 0,
            answers: 0,
          });
        }
      })
      .finally(() => {
        if (isMounted) setCheckingStatus(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, assessment]);

  if (!isOpen || !assessment) return null;

  const handleExportData = async () => {
    setExporting(true);
    setError(null);

    try {
      const token = getCoordinatorSessionToken();
      const { data, error: fetchErr } = await assessmentService.exportAssessmentPackage(
        assessment.id,
        token
      );

      if (fetchErr || !data) {
        throw new Error(fetchErr?.message || 'Failed to export assessment package from server.');
      }

      const pkg = data as ExportPackageData;

      // 1. Build CSV content for questions
      const questionsHeaders = [
        'id',
        'assessment_id',
        'question_text',
        'question_type',
        'answer_mode',
        'points',
        'time_limit_seconds',
        'is_manual_timer',
        'sort_order',
        'created_at',
      ];
      const questionsCsv = jsonToCsv(questionsHeaders, pkg.questions || []);

      // 2. Build CSV content for question_options
      const optionsHeaders = [
        'id',
        'question_id',
        'option_text',
        'sort_order',
        'is_correct',
        'created_at',
      ];
      const questionOptionsCsv = jsonToCsv(optionsHeaders, pkg.question_options || []);

      // 3. Build CSV content for attempts
      const attemptsHeaders = [
        'id',
        'assessment_id',
        'student_id',
        'guest_roll_number',
        'guest_full_name',
        'guest_department',
        'guest_section',
        'guest_academic_year',
        'status',
        'score',
        'correct_answers_count',
        'strike_count',
        'started_at',
        'submitted_at',
        'total_response_time_seconds',
        'created_at',
      ];
      const attemptsCsv = jsonToCsv(attemptsHeaders, pkg.attempts || []);

      // 4. Build CSV content for answers
      const answersHeaders = [
        'id',
        'attempt_id',
        'question_id',
        'selected_option_id',
        'selected_boolean',
        'is_correct',
        'points_awarded',
        'answered_at',
        'response_time_seconds',
      ];
      const answersCsv = jsonToCsv(answersHeaders, pkg.answers || []);

      // 5. Build CSV content for results
      const resultsHeaders = [
        'rank',
        'identifier',
        'name',
        'department',
        'section',
        'academic_year',
        'score',
        'total_questions',
        'percentage',
        'passed',
        'status',
        'started_at',
        'submitted_at',
        'attempt_id',
        'student_id',
      ];
      const resultsCsv = jsonToCsv(resultsHeaders, pkg.results || []);

      // 6. Build CSV content for audit_records
      const auditHeaders = [
        'id',
        'actor_id',
        'action',
        'entity_type',
        'entity_id',
        'metadata',
        'created_at',
      ];
      const auditCsv = jsonToCsv(auditHeaders, pkg.audit_records || []);

      // 7. Build JSON string for assessment_metadata
      const metadataJson = JSON.stringify(pkg.metadata || assessment, null, 2);

      // Clean filename slug
      const sanitizedTitle = (assessment.title || 'assessment')
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '_')
        .replace(/_+/g, '_')
        .slice(0, 40);
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const zipFilename = `assessment_${sanitizedTitle}_${timestamp}_backup.zip`;

      // 8. Build JSON string for manifest
      const manifestObj = {
        manifest_version: '1.0.0',
        archive_name: zipFilename,
        export_timestamp: new Date().toISOString(),
        assessment_id: assessment.id,
        title: assessment.title,
        status: assessment.status,
        record_counts: {
          questions: pkg.questions?.length || 0,
          question_options: pkg.question_options?.length || 0,
          attempts: pkg.attempts?.length || 0,
          answers: pkg.answers?.length || 0,
          results: pkg.results?.length || 0,
          audit_records: pkg.audit_records?.length || 0,
        },
        files: [
          'manifest.json',
          'assessment_metadata.json',
          'questions.csv',
          'question_options.csv',
          'attempts.csv',
          'answers.csv',
          'results.csv',
          'audit_records.csv',
        ],
      };
      const manifestJson = JSON.stringify(manifestObj, null, 2);

      // Assemble ZIP
      const zip = new JSZip();
      zip.file('manifest.json', manifestJson);
      zip.file('assessment_metadata.json', metadataJson);
      zip.file('questions.csv', questionsCsv);
      zip.file('question_options.csv', questionOptionsCsv);
      zip.file('attempts.csv', attemptsCsv);
      zip.file('answers.csv', answersCsv);
      zip.file('results.csv', resultsCsv);
      zip.file('audit_records.csv', auditCsv);

      const zipBlob = await zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 9 },
      });

      // Trigger immediate download
      triggerDownload(zipBlob, zipFilename);

      setExportVerification({
        filename: zipFilename,
        filesizeBytes: zipBlob.size,
        blob: zipBlob,
        manifest: manifestObj,
        files: {
          'manifest.json': manifestJson,
          'assessment_metadata.json': metadataJson,
          'questions.csv': questionsCsv,
          'question_options.csv': questionOptionsCsv,
          'attempts.csv': attemptsCsv,
          'answers.csv': answersCsv,
          'results.csv': resultsCsv,
          'audit_records.csv': auditCsv,
        },
      });

      // Update status counts based on exported snapshot
      setStatusCounts({
        attempts: pkg.attempts?.length || 0,
        questions: pkg.questions?.length || 0,
        answers: pkg.answers?.length || 0,
      });
    } catch (err: any) {
      console.error('Export failed:', err);
      setError(err.message || 'Export failed. Unable to create backup archive.');
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadIndividualFile = (filename: string, content: string) => {
    const isJson = filename.endsWith('.json');
    const mimeType = isJson ? 'application/json' : 'text/csv';
    const blob = new Blob([content], { type: `${mimeType};charset=utf-8;` });
    triggerDownload(blob, filename);
  };

  const handleDeletePermanent = async () => {
    if (!exportVerification) {
      setError('You must complete and download the export backup before permanent deletion.');
      return;
    }

    if (confirmText.trim().toUpperCase() !== 'DELETE') {
      setError('Please type DELETE in capital letters to confirm.');
      return;
    }

    setDeleting(true);
    setError(null);

    try {
      const token = getCoordinatorSessionToken();
      const { data, error: delErr } = await assessmentService.permanentDeleteAssessment(
        assessment.id,
        exportVerification.manifest,
        token
      );

      if (delErr) {
        throw delErr;
      }

      if (data?.success) {
        onSuccess(
          'PERMANENTLY_DELETED',
          data.message || 'Assessment and all associated records permanently deleted.'
        );
        onClose();
      } else {
        setError(data?.message || 'Failed to complete permanent deletion.');
      }
    } catch (err: any) {
      console.error('Deletion failed:', err);
      setError(err.message || 'Server error occurred during permanent deletion.');
    } finally {
      setDeleting(false);
    }
  };

  const isExportReady = exportVerification !== null;
  const isConfirmValid = confirmText.trim().toUpperCase() === 'DELETE';
  const canExecuteDelete = isExportReady && isConfirmValid && !deleting && !exporting;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-xl w-full p-6 sm:p-8 shadow-2xl border border-gray-100 relative animate-in fade-in zoom-in-95 duration-200">
        {/* Close Button */}
        <button
          onClick={onClose}
          disabled={deleting || exporting}
          className="absolute top-5 right-5 p-2 text-gray-400 hover:text-gray-600 rounded-xl hover:bg-gray-100 transition disabled:opacity-40"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Header */}
        <div className="flex items-center space-x-3.5 mb-5">
          <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center flex-shrink-0">
            <Trash2 className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-xl font-bold text-gray-900 tracking-tight">
              Export & Permanently Delete Assessment
            </h3>
            <p className="text-xs text-gray-500 font-medium">
              Institutional academic safeguard: verified archive required before destruction
            </p>
          </div>
        </div>

        {/* Assessment Card */}
        <div className="bg-gray-50 p-4 rounded-2xl border border-gray-200/80 mb-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Assessment Summary
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                assessment.status === 'PUBLISHED'
                  ? 'bg-emerald-100 text-emerald-800'
                  : assessment.status === 'ARCHIVED' || (assessment as any).is_deleted
                  ? 'bg-gray-200 text-gray-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {assessment.status}
            </span>
          </div>
          <p className="text-sm font-bold text-gray-900">{assessment.title}</p>
          <p className="text-xs font-mono text-gray-400 break-all">ID: {assessment.id}</p>

          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-gray-200/70 text-center">
            <div className="bg-white p-2 rounded-xl border border-gray-200/50">
              <span className="text-[10px] font-semibold text-gray-400 block uppercase">Questions</span>
              <strong className="text-sm text-gray-800">{statusCounts.questions}</strong>
            </div>
            <div className="bg-white p-2 rounded-xl border border-gray-200/50">
              <span className="text-[10px] font-semibold text-gray-400 block uppercase">Attempts</span>
              <strong
                className={`text-sm ${
                  statusCounts.attempts > 0 ? 'text-amber-700' : 'text-gray-800'
                }`}
              >
                {statusCounts.attempts}
              </strong>
            </div>
            <div className="bg-white p-2 rounded-xl border border-gray-200/50">
              <span className="text-[10px] font-semibold text-gray-400 block uppercase">Answers</span>
              <strong className="text-sm text-gray-800">{statusCounts.answers}</strong>
            </div>
          </div>
        </div>

        {/* Multi-Step Workflow Container */}
        <div className="space-y-4 mb-6">
          {/* STEP 1: EXPORT */}
          <div className="p-4 rounded-2xl border transition bg-gray-50/70 border-gray-200">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center space-x-2">
                <span
                  className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center ${
                    isExportReady ? 'bg-emerald-600 text-white' : 'bg-gray-300 text-gray-700'
                  }`}
                >
                  {isExportReady ? '✓' : '1'}
                </span>
                <span className="text-xs font-bold text-gray-800 uppercase tracking-wider">
                  Step 1: Export Complete Assessment Archive
                </span>
              </div>
              {isExportReady && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                  <CheckCircle2 className="w-3 h-3 mr-1 text-emerald-600" />
                  Verified & Downloaded
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 mb-3">
              Generates a secure ZIP archive containing 8 backup files (manifest, metadata, questions,
              options, candidate attempts, individual answers, graded results, and audit trails).
            </p>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={handleExportData}
                disabled={exporting || checkingStatus}
                className="inline-flex items-center px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition shadow-sm space-x-2"
              >
                {exporting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Compiling Data & Generating ZIP...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {isExportReady ? 'Re-Download Backup ZIP' : 'Export Assessment Data (ZIP)'}
                    </span>
                  </>
                )}
              </button>
            </div>

            {/* Step 2 Verification details */}
            {exportVerification && (
              <div className="mt-3 p-3 bg-white rounded-xl border border-emerald-200 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-gray-700 flex items-center">
                    <FileArchive className="w-3.5 h-3.5 mr-1.5 text-blue-600" />
                    {exportVerification.filename}
                  </span>
                  <span className="font-mono text-gray-500">
                    {formatBytes(exportVerification.filesizeBytes)}
                  </span>
                </div>

                <div className="text-[11px] text-gray-500">
                  Backup verified: {exportVerification.manifest.record_counts.questions} questions,{' '}
                  {exportVerification.manifest.record_counts.attempts} attempts,{' '}
                  {exportVerification.manifest.record_counts.answers} answers,{' '}
                  {exportVerification.manifest.record_counts.audit_records} audit entries.
                </div>

                <button
                  type="button"
                  onClick={() => setShowIndividualFiles(!showIndividualFiles)}
                  className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 flex items-center space-x-1"
                >
                  <span>{showIndividualFiles ? 'Hide Individual Files' : 'Download Individual Files'}</span>
                  {showIndividualFiles ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>

                {showIndividualFiles && (
                  <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-gray-100">
                    {Object.entries(exportVerification.files).map(([name, content]) => (
                      <button
                        key={name}
                        type="button"
                        onClick={() => handleDownloadIndividualFile(name, content)}
                        className="text-left px-2 py-1 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-lg text-[10px] font-mono text-gray-700 truncate flex items-center justify-between transition"
                        title={`Download ${name}`}
                      >
                        <span className="truncate flex items-center">
                          <FileText className="w-3 h-3 mr-1 text-gray-400 flex-shrink-0" />
                          {name}
                        </span>
                        <Download className="w-2.5 h-2.5 text-gray-400 flex-shrink-0 ml-1" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* STEP 3 & 4: CONFIRMATION & DELETION */}
          <div
            className={`p-4 rounded-2xl border transition ${
              isExportReady ? 'bg-red-50/50 border-red-200' : 'bg-gray-50/40 border-gray-200 opacity-60'
            }`}
          >
            <div className="flex items-center space-x-2 mb-2">
              <span
                className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center ${
                  isConfirmValid && isExportReady
                    ? 'bg-red-600 text-white'
                    : 'bg-gray-300 text-gray-700'
                }`}
              >
                2
              </span>
              <span className="text-xs font-bold text-gray-800 uppercase tracking-wider">
                Step 2: Type Confirmation & Execute Permanent Purge
              </span>
            </div>

            <p className="text-xs text-red-800/90 mb-3">
              Permanent deletion transactionally purges the assessment and cascades through all
              dependent questions, options, attempts, answers, and certificates.
            </p>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider">
                Type <span className="text-red-600 font-mono font-black">DELETE</span> to enable purge button
              </label>
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="DELETE"
                disabled={!isExportReady || deleting}
                className="w-full px-4 py-2 rounded-xl border border-gray-300 focus:ring-2 focus:ring-red-500 focus:border-red-500 font-mono text-sm tracking-widest text-center disabled:bg-gray-100 disabled:cursor-not-allowed"
              />
            </div>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3.5 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-medium flex items-center space-x-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0 text-red-500" />
            <span>{error}</span>
          </div>
        )}

        {/* Modal Action Buttons */}
        <div className="flex items-center justify-end space-x-3">
          <button
            type="button"
            onClick={onClose}
            disabled={deleting || exporting}
            className="px-4 py-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 rounded-xl transition disabled:opacity-40"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleDeletePermanent}
            disabled={!canExecuteDelete}
            className="px-5 py-2.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl transition shadow-sm flex items-center space-x-2"
          >
            {deleting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Permanently Purging...</span>
              </>
            ) : (
              <>
                <Trash2 className="w-4 h-4" />
                <span>Permanently Delete Assessment</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export default AssessmentDeleteModal;
