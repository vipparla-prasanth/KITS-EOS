import { useEffect, useState } from 'react';
import { onSessionWarning } from '../utils/sessionLifecycle';

/**
 * SessionExpiryNotice
 * 
 * Displays an institutional security alert 30 seconds prior to 15-minute expiration.
 * In accordance with absolute 15-minute policy:
 * - Contains NO extend button or "stay logged in" control.
 * - Informs the user to complete or save any immediate work.
 */
export function SessionExpiryNotice() {
  const [showWarning, setShowWarning] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(30);

  useEffect(() => {
    let countdownInterval: any = null;

    const unsubscribe = onSessionWarning((isWarning, remainingMs) => {
      setShowWarning(isWarning);
      if (isWarning) {
        setSecondsRemaining(Math.max(1, Math.round(remainingMs / 1000)));

        clearInterval(countdownInterval);
        countdownInterval = setInterval(() => {
          setSecondsRemaining((prev) => {
            if (prev <= 1) {
              clearInterval(countdownInterval);
              return 0;
            }
            return prev - 1;
          });
        }, 1000);
      } else {
        clearInterval(countdownInterval);
      }
    });

    return () => {
      unsubscribe();
      clearInterval(countdownInterval);
    };
  }, []);

  if (!showWarning || secondsRemaining <= 0) return null;

  return (
    <>
      <style>{`
        @keyframes sessionNoticeSlideUpFade {
          0% {
            opacity: 0;
            transform: translateY(8px);
          }
          100% {
            opacity: 1;
            transform: translateY(0);
          }
        }
      `}</style>
      <div 
        role="alert" 
        aria-live="assertive"
        className="fixed top-4 right-4 z-50 max-w-sm sm:max-w-md w-[calc(100vw-2rem)] sm:w-full p-4 rounded-2xl transition-all duration-300 pointer-events-auto select-none"
        style={{
          backgroundColor: 'rgba(255, 255, 255, 0.94)',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          border: '1px solid rgba(245, 158, 11, 0.35)',
          boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.08), 0 8px 10px -6px rgba(0, 0, 0, 0.04), 0 0 0 1px rgba(245, 158, 11, 0.15)',
          animation: 'sessionNoticeSlideUpFade 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards',
        }}
      >
        <div className="flex items-start gap-3">
          {/* Warning Icon: Retain triangle, clear amber background */}
          <div 
            className="p-2.5 rounded-xl shrink-0 mt-0.5 flex items-center justify-center shadow-xs"
            style={{
              backgroundColor: '#FEF3C7',
              border: '1px solid rgba(245, 158, 11, 0.35)',
              color: '#B45309',
            }}
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>

          <div className="flex-1 min-w-0">
            {/* Heading: SESSION EXPIRING SOON in strong amber/warning color */}
            <h4 
              className="text-xs sm:text-sm font-black uppercase tracking-wider font-sans"
              style={{ color: '#B45309' }}
            >
              SESSION EXPIRING SOON
            </h4>

            {/* Description: Dark charcoal/navy readable text with prominent countdown badge */}
            <p 
              className="text-xs sm:text-[13px] mt-1.5 leading-relaxed font-medium font-sans"
              style={{ color: '#0F172A' }}
            >
              Your institutional session will expire in{' '}
              <span 
                className="inline-flex items-center px-1.5 py-0.5 rounded-md font-black tabular-nums mx-0.5 shadow-2xs"
                style={{
                  backgroundColor: '#FEF3C7',
                  color: '#92400E',
                  border: '1px solid rgba(245, 158, 11, 0.4)',
                }}
              >
                {secondsRemaining}s
              </span>
              . For institutional security, please complete and save any pending actions.
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
