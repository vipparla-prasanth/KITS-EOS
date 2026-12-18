import { useState } from 'react';
import { RotateCcw, AlertTriangle, CheckCircle2, Mail, Clock, X } from 'lucide-react';
import { supabase } from '@kits-eos/shared/src/api/client';

interface SwitchBackEmailModalProps {
  isOpen: boolean;
  currentEmail: string;
  previousEmail: string;
  requestId?: string;
  onClose: () => void;
  onSuccess: (restoredEmail: string) => Promise<void> | void;
}

export function SwitchBackEmailModal({
  isOpen,
  currentEmail,
  previousEmail,
  requestId,
  onClose,
  onSuccess,
}: SwitchBackEmailModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  if (!isOpen) return null;

  const handleConfirmSwitchBack = async () => {
    setErrorMsg(null);

    const confirmed = window.confirm(
      `Are you sure you want to revert your login email back to ${previousEmail}?`
    );
    if (!confirmed) return;

    setIsSubmitting(true);

    try {
      const { data, error } = await supabase.rpc('student_switch_back_to_previous_email', {
        p_request_id: requestId || null,
      });

      if (error) {
        throw new Error(error.message || 'Server error switching back email.');
      }

      if (data && !data.success) {
        throw new Error(data.message || 'Could not revert to previous email.');
      }

      setIsSuccess(true);
      await onSuccess(data?.restored_email || previousEmail);
    } catch (err: any) {
      console.error('Switch back failed:', err);
      setErrorMsg(err.message || 'Failed to switch back. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-gray-100 overflow-hidden flex flex-col">
        {/* Header Bar */}
        <div className="p-5 border-b border-gray-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-kits-blue flex items-center justify-center font-bold">
              <RotateCcw className="w-5 h-5 text-kits-blue" />
            </div>
            <div>
              <h3 className="text-sm font-black text-gray-900 uppercase tracking-tight">
                Switch Back to Previous Email
              </h3>
              <p className="text-[11px] text-gray-500 font-medium">Revert to prior login address</p>
            </div>
          </div>
          {!isSuccess && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 text-xs">
          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {!isSuccess ? (
            <div className="space-y-4">
              <p className="text-gray-600 leading-relaxed text-[11.5px]">
                You can immediately revert your active login email to your previously registered address.
                No additional administrator re-approval is required.
              </p>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3 font-mono text-xs">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 font-sans block mb-0.5">
                    Currently Active Email
                  </span>
                  <div className="flex items-center gap-2 text-slate-700">
                    <Mail className="w-3.5 h-3.5 text-gray-400" />
                    <span>{currentEmail}</span>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200/70">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 font-sans block mb-0.5">
                    Email to Restore
                  </span>
                  <div className="flex items-center gap-2 text-emerald-800 font-bold">
                    <Mail className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{previousEmail}</span>
                  </div>
                </div>
              </div>

              <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl text-[11px] text-blue-900">
                Your permanent student ID, roll number, and all associated academic records, certificates, and event registrations will remain intact.
              </div>

              <div className="flex items-center justify-between gap-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-bold hover:bg-gray-50 transition cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleConfirmSwitchBack}
                  className="px-5 py-2.5 rounded-xl bg-kits-blue hover:bg-blue-800 text-white font-bold transition flex items-center gap-1.5 shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Clock className="w-3.5 h-3.5 animate-spin" />
                      <span>Switching Back...</span>
                    </>
                  ) : (
                    <>
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Confirm Switch Back</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="text-center space-y-4 py-2">
              <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-7 h-7" />
              </div>

              <div className="space-y-1">
                <h4 className="text-base font-black text-gray-900 tracking-tight">
                  Email Reverted Successfully!
                </h4>
                <p className="text-xs text-gray-600 max-w-xs mx-auto">
                  Your login email address has been restored to <strong className="font-mono text-gray-900">{previousEmail}</strong>.
                </p>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-2.5 rounded-xl bg-kits-blue hover:bg-blue-800 text-white font-bold transition shadow-sm cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
