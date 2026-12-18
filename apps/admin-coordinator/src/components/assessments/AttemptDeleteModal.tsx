import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  Trash2,
  X,
  ShieldAlert,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { assessmentService } from '@kits-eos/shared';
import { getCoordinatorSessionToken } from '../../utils/coordinatorSession';

interface AttemptDeleteModalProps {
  isOpen: boolean;
  onClose: () => void;
  assessmentId: string;
  assessmentTitle: string;
  attemptIds: string[];
  attempts: any[];
  onSuccess: (deletedCount: number, message?: string) => void;
  onRequestRevocation?: (certificateId: string, attemptId: string) => void;
}

export function AttemptDeleteModal({
  isOpen,
  onClose,
  assessmentId,
  assessmentTitle,
  attemptIds,
  attempts,
  onSuccess,
  onRequestRevocation: _onRequestRevocation,
}: AttemptDeleteModalProps) {
  const [actionType, setActionType] = useState<'RESET' | 'DELETE'>('RESET');
  const [resetReason, setResetReason] = useState('');
  const [typedConfirm, setTypedConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActionType(attemptIds.length === 1 ? 'RESET' : 'DELETE');
      setResetReason('');
      setTypedConfirm('');
      setError(null);
      setLoading(false);
    }
  }, [isOpen, attemptIds.length]);

  if (!isOpen) return null;

  // Identify any attempts in the selection that have active official certificates
  const selectedAttempts = attempts.filter((att) => attemptIds.includes(att.id));
  const protectedAttempts = selectedAttempts.filter(
    (att) => att.has_active_certificate || (att.certificate_id && !att.certificate_revoked)
  );
  const isBlockedByCertificate = actionType === 'DELETE' && protectedAttempts.length > 0;
  const isInputValid = actionType === 'RESET' ? resetReason.trim().length >= 5 : typedConfirm.trim() === 'DELETE';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isInputValid || isBlockedByCertificate || loading) return;

    setLoading(true);
    setError(null);

    const token = getCoordinatorSessionToken();

    try {
      if (actionType === 'RESET') {
        const attemptId = attemptIds[0];
        const { data, error: err } = await assessmentService.adminResetStudentAttempt(
          assessmentId,
          attemptId,
          resetReason.trim(),
          token || undefined
        );
        if (err) throw err;
        if (data?.success) {
          onSuccess(1, 'Attempt successfully reset and logged to audit ledger. Student is now permitted to initiate a fresh attempt.');
          onClose();
        } else {
          throw new Error(data?.message || 'Failed to reset student attempt.');
        }
      } else {
        const { data, error: err } = await assessmentService.deleteAssessmentAttempts(
          assessmentId,
          attemptIds,
          token || undefined
        );

        if (err) throw err;

        if (data?.success) {
          onSuccess(data.deleted_count || attemptIds.length, `${data.deleted_count || attemptIds.length} attempt(s) deleted permanently.`);
          onClose();
        } else {
          throw new Error(data?.message || 'Failed to delete assessment attempts.');
        }
      }
    } catch (err: any) {
      console.error('Failed to process attempt action:', err);
      setError(err.message || 'Server error while processing attempt.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-8 shadow-2xl border border-gray-200 space-y-5 animate-in fade-in zoom-in duration-150">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-center space-x-3">
            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
              actionType === 'RESET'
                ? 'bg-amber-50 border border-amber-200 text-amber-600'
                : 'bg-red-50 border border-red-200 text-[#C8102E]'
            }`}>
              {actionType === 'RESET' ? <RotateCcw className="w-6 h-6" /> : <Trash2 className="w-6 h-6" />}
            </div>
            <div>
              <h3 className="text-lg font-black text-[#003366] tracking-tight">
                {actionType === 'RESET' ? 'Reset Student Attempt' : `Delete Assessment Attempt${attemptIds.length > 1 ? 's' : ''}`}
              </h3>
              <p className="text-xs text-gray-500 font-medium">
                {actionType === 'RESET' ? 'Permit Fresh Attempt with Audit Tombstone' : 'Permanent Record Removal'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={loading}
            className="p-1.5 text-gray-400 hover:text-gray-700 rounded-xl hover:bg-gray-100 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Mode Toggle (Only when 1 attempt selected) */}
        {attemptIds.length === 1 && (
          <div className="grid grid-cols-2 p-1 bg-gray-100 rounded-2xl gap-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setActionType('RESET')}
              className={`py-2 px-3 rounded-xl transition ${
                actionType === 'RESET'
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              Reset & Allow Retake
            </button>
            <button
              type="button"
              onClick={() => setActionType('DELETE')}
              className={`py-2 px-3 rounded-xl transition ${
                actionType === 'DELETE'
                  ? 'bg-white text-red-600 shadow-xs'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              Permanent Delete
            </button>
          </div>
        )}

        {/* Candidate & Attempt Details Card for Single Selection */}
        {selectedAttempts.length === 1 && selectedAttempts[0] && (
          <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 text-xs space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-gray-500 font-medium">Candidate:</span>
              <span className="font-bold text-gray-900">
                {selectedAttempts[0].student_name || selectedAttempts[0].students?.full_name || selectedAttempts[0].users?.email || 'Anonymous Student'}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-gray-500 font-medium">Roll Number:</span>
              <span className="font-bold font-mono text-gray-800">
                {selectedAttempts[0].roll_number || selectedAttempts[0].students?.roll_number || 'N/A'}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-gray-500 font-medium">Attempt Status:</span>
              <span className="font-bold px-2 py-0.5 rounded-full text-[10px] bg-blue-50 text-blue-700 border border-blue-200">
                {selectedAttempts[0].status}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-gray-500 font-medium">Current Score:</span>
              <span className="font-bold font-mono text-gray-900">
                {selectedAttempts[0].score ?? 0} pts
              </span>
            </div>
          </div>
        )}

        {/* Assessment Scope & Records Summary */}
        <div className="bg-gray-50 rounded-2xl p-4 border border-gray-100 text-xs space-y-2">
          <div className="flex justify-between items-center">
            <span className="text-gray-500 font-medium">Target Assessment:</span>
            <span className="font-bold text-[#003366] truncate max-w-[240px]">{assessmentTitle}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-gray-500 font-medium">Selected Attempt:</span>
            <span className="font-extrabold text-[#C8102E] font-mono">
              {attemptIds.length} Attempt{attemptIds.length > 1 ? 's' : ''}
            </span>
          </div>
          <div className="pt-2 border-t border-gray-200/80 text-[11px] text-gray-600 leading-relaxed">
            {actionType === 'RESET'
              ? 'Resetting atomically deactivates this attempt and logs an immutable audit tombstone with your operator identity. The candidate will immediately be permitted to start a fresh examination attempt without encountering duplicate submission locks.'
              : 'Permanent deletion completely removes all responses and proctoring telemetry for the selected attempts. Scoreboards and metrics will update accordingly.'}
          </div>
        </div>

        {/* Permanent Warning Banner */}
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs space-y-1">
          <div className="flex items-center space-x-1.5 font-bold text-red-900">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>Permanent Action & Attempt Reset Warning</span>
          </div>
          <p className="text-[11px] text-red-700 leading-relaxed">
            {actionType === 'RESET'
              ? 'Resetting will preserve an audit tombstone and immediately allow the student to retake the assessment if the test window remains open.'
              : 'Deleting will permanently remove all submitted answers, response telemetry, and proctoring logs for the selected candidate(s), resetting their attempt status and allowing a fresh attempt if the test window remains open. Student profiles and question banks are NOT deleted.'}
          </p>
        </div>

        {/* Certificate / Award Protection Safeguard */}
        {isBlockedByCertificate && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl space-y-3">
            <div className="flex items-start space-x-2.5">
              <ShieldAlert className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
              <div>
                <h4 className="text-xs font-bold text-amber-900">
                  Protected by Active Official Record ({protectedAttempts.length})
                </h4>
                <p className="text-[11px] text-amber-800 mt-0.5 leading-relaxed">
                  Institutional policy prohibits deleting attempts associated with active official distinctions or awards.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Error Feedback */}
        {error && (
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-red-800 text-xs flex items-center space-x-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0 text-[#C8102E]" />
            <span>{error}</span>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {actionType === 'RESET' ? (
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                Audit Reason for Reset / Fresh Attempt <span className="text-red-500">*</span>
              </label>
              <textarea
                required
                rows={3}
                value={resetReason}
                onChange={(e) => setResetReason(e.target.value)}
                placeholder="e.g. Student reported browser freeze and lost session. Authorized fresh attempt."
                disabled={loading}
                className="w-full px-3.5 py-2.5 text-xs bg-gray-50 border border-gray-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 disabled:opacity-50"
              />
              <p className="text-[11px] text-gray-400 mt-1">
                Mandatory for institutional compliance. Recorded in the audit ledger.
              </p>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                Type <span className="text-[#C8102E] font-mono">DELETE</span> to confirm
              </label>
              <input
                type="text"
                value={typedConfirm}
                onChange={(e) => setTypedConfirm(e.target.value)}
                placeholder="Type DELETE"
                disabled={loading || isBlockedByCertificate}
                autoComplete="off"
                className="w-full px-4 py-2.5 text-xs font-mono bg-gray-50 border border-gray-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C8102E]/20 focus:border-[#C8102E] disabled:opacity-50"
              />
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 hover:bg-gray-50 text-xs font-semibold rounded-xl transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!isInputValid || isBlockedByCertificate || loading}
              className={`flex-1 inline-flex items-center justify-center px-4 py-2.5 text-white text-xs font-bold rounded-xl transition shadow-sm space-x-1.5 disabled:opacity-40 disabled:cursor-not-allowed ${
                actionType === 'RESET'
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-[#C8102E] hover:bg-[#a50d26]'
              }`}
            >
              {loading ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Processing...</span>
                </>
              ) : actionType === 'RESET' ? (
                <>
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset & Allow Retake</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Confirm Delete</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
