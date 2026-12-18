import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, ArrowLeft } from 'lucide-react';

interface AssessmentsWelcomeScreenProps {
  onComplete: () => void;
  conductedBy?: string | null;
}

/**
 * Top-Left Corner Decorative Ribbon SVG
 * Renders edge-to-edge institutional curves pinned to viewport top-left
 */
function TopLeftCornerAccent({ variant = 'twoTone' }: { variant?: 'twoTone' | 'redOnly' }) {
  return (
    <svg
      viewBox="0 0 300 300"
      className="absolute top-0 left-0 w-36 h-36 sm:w-60 sm:h-60 md:w-80 md:h-80 lg:w-[360px] lg:h-[360px] pointer-events-none select-none z-0"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {variant === 'twoTone' ? (
        <>
          {/* Deep Red Top Layer */}
          <path
            d="M 0 0 L 220 0 C 160 30, 50 110, 0 240 Z"
            fill="#C8102E"
          />
          {/* Navy Blue Accent Underneath */}
          <path
            d="M 0 55 C 50 85, 110 65, 185 0 L 220 0 C 150 50, 60 125, 0 180 Z"
            fill="#003366"
          />
        </>
      ) : (
        <path
          d="M 0 0 L 210 0 C 150 35, 45 110, 0 220 Z"
          fill="#C8102E"
        />
      )}
    </svg>
  );
}

/**
 * Bottom-Right Corner Decorative Ribbon SVG
 * Renders edge-to-edge institutional curves pinned to viewport bottom-right
 */
function BottomRightCornerAccent() {
  return (
    <svg
      viewBox="0 0 300 300"
      className="absolute bottom-0 right-0 w-36 h-36 sm:w-60 sm:h-60 md:w-80 md:h-80 lg:w-[360px] lg:h-[360px] pointer-events-none select-none z-0"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Navy Ribbon Curve */}
      <path
        d="M 125 300 C 175 230, 245 150, 300 75 L 300 115 C 235 190, 195 245, 170 300 Z"
        fill="#003366"
      />
      {/* Red Corner Arc */}
      <path
        d="M 75 300 C 195 240, 270 135, 300 65 L 300 300 Z"
        fill="#C8102E"
      />
    </svg>
  );
}

/**
 * Dual Swoosh Underline for EVALIX Wordmark
 * Renders top Red curve and bottom Navy curve
 */
function WordmarkSwoosh() {
  return (
    <svg
      viewBox="0 0 500 36"
      fill="none"
      className="w-64 sm:w-80 md:w-[440px] lg:w-[500px] h-auto mx-auto mt-2 sm:mt-3"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Top Red Swoosh */}
      <path
        d="M 10 12 C 140 24, 360 24, 490 12 C 360 17, 140 17, 10 12 Z"
        fill="#C8102E"
      />
      {/* Bottom Navy Swoosh */}
      <path
        d="M 40 22 C 160 32, 340 32, 460 22 C 340 27, 160 27, 40 22 Z"
        fill="#003366"
      />
    </svg>
  );
}

/**
 * Custom Feature Card Icon: Skill Evaluation (Clipboard with red checkmarks)
 */
function SkillEvaluationIcon() {
  return (
    <svg viewBox="0 0 48 48" className="w-9 h-9 sm:w-11 sm:h-11" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="11" y="9" width="26" height="33" rx="4" stroke="#003366" strokeWidth="2.5" />
      <path d="M 18 10 C 18 7.5, 20 6, 22 6 L 26 6 C 28 6, 30 7.5, 30 10 L 32 10 C 33 10, 34 11, 34 12 L 34 13 L 14 13 L 14 12 C 14 11, 15 10, 16 10 Z" fill="#003366" />
      <path d="M 17 20 L 19.5 22.5 L 23.5 17.5" stroke="#C8102E" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="26" y1="20" x2="31" y2="20" stroke="#003366" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M 17 27 L 19.5 29.5 L 23.5 24.5" stroke="#C8102E" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="26" y1="27" x2="31" y2="27" stroke="#003366" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M 17 34 L 19.5 36.5 L 23.5 31.5" stroke="#C8102E" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="26" y1="34" x2="31" y2="34" stroke="#003366" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Custom Feature Card Icon: Performance Tracking (Bar chart with upward trending red arrow)
 */
function PerformanceTrackingIcon() {
  return (
    <svg viewBox="0 0 48 48" className="w-9 h-9 sm:w-11 sm:h-11" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="12" y="28" width="5" height="12" rx="1.5" stroke="#003366" strokeWidth="2.4" />
      <rect x="21" y="22" width="5" height="18" rx="1.5" stroke="#003366" strokeWidth="2.4" />
      <rect x="30" y="15" width="5" height="25" rx="1.5" stroke="#003366" strokeWidth="2.4" />
      <path d="M 12 24 C 18 20, 24 16, 36 8" stroke="#C8102E" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M 30 7 L 37 7 L 37 14" stroke="#C8102E" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Custom Feature Card Icon: Live Leaderboard (Trophy with central red star)
 */
function LiveLeaderboardIcon() {
  return (
    <svg viewBox="0 0 48 48" className="w-9 h-9 sm:w-11 sm:h-11" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M 15 10 L 33 10 C 33 21, 28 26, 24 28 C 20 26, 15 21, 15 10 Z" stroke="#003366" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M 15 13 C 10 13, 10 21, 15 22" stroke="#003366" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M 33 13 C 38 13, 38 21, 33 22" stroke="#003366" strokeWidth="2.2" strokeLinecap="round" />
      <line x1="24" y1="28" x2="24" y2="34" stroke="#003366" strokeWidth="2.5" />
      <path d="M 17 38 L 31 38" stroke="#003366" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="19" y="34" width="10" height="4" rx="1" fill="#003366" />
      <path
        d="M 24 15.5 L 25.2 18.5 L 28.5 18.7 L 26 20.8 L 26.8 24 L 24 22.2 L 21.2 24 L 22 20.8 L 19.5 18.7 L 22.8 18.5 Z"
        fill="#C8102E"
      />
    </svg>
  );
}

export function AssessmentsWelcomeScreen({ onComplete }: AssessmentsWelcomeScreenProps) {
  // Exactly Two Sequential Stages: 1 = Brand Intro, 2 = Welcome & Feature Cards
  const [stage, setStage] = useState<1 | 2>(1);
  const [isTransitioning, setIsTransitioning] = useState<boolean>(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(false);

  const clickLocked = useRef(false);

  // Check reduced-motion accessibility preference
  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mediaQuery.matches) {
      setPrefersReducedMotion(true);
    }
  }, []);

  // Standard cubic bezier for smooth, professional motion
  const easeCurve = [0.22, 1, 0.36, 1] as const;

  // Manual Stage 1 -> Stage 2 progression
  const handleNext = () => {
    if (isTransitioning) return;
    setIsTransitioning(true);
    setTimeout(() => {
      setStage(2);
      setIsTransitioning(false);
    }, prefersReducedMotion ? 0 : 250);
  };

  // Manual Stage 2 -> Stage 1 back progression
  const handleBack = () => {
    if (isTransitioning) return;
    setIsTransitioning(true);
    setTimeout(() => {
      setStage(1);
      setIsTransitioning(false);
    }, prefersReducedMotion ? 0 : 250);
  };

  // Exit welcome screen and launch existing assessment flow
  const handleEnterAssessments = () => {
    if (clickLocked.current) return;
    clickLocked.current = true;
    onComplete();
  };

  return (
    <div
      className="fixed inset-0 z-50 w-screen h-screen min-h-dvh max-h-dvh overflow-x-hidden overflow-y-auto sm:overflow-hidden bg-white text-slate-900 select-none flex flex-col justify-between"
      role="region"
      aria-label="EVALIX Student Assessment Platform Welcome Experience"
    >
      <AnimatePresence mode="wait">
        {/* ========================================================================= */}
        {/* STAGE 1 — FULL-SCREEN BRAND INTRODUCTION                                  */}
        {/* ========================================================================= */}
        {stage === 1 ? (
          <motion.div
            key="stage-1"
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -30 }}
            animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, x: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -30 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.35, ease: easeCurve }}
            className="relative w-full h-full min-h-full flex-1 flex flex-col justify-between p-6 sm:p-10 md:p-14 text-center z-10"
          >
            {/* Viewport Edge Corner Accents */}
            <TopLeftCornerAccent variant="twoTone" />
            <BottomRightCornerAccent />

            {/* 1. Top Section: Institutional Branding Row (College Logo + Typography + NAAC A Logo) */}
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: -16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.5, ease: easeCurve }}
              className="relative z-10 w-full max-w-3xl mx-auto px-2 sm:px-4 pt-2 sm:pt-4 md:pt-6"
            >
              <div className="flex items-center justify-center gap-3 sm:gap-6 md:gap-10">
                {/* Left: KITS College Logo */}
                <img
                  src="/college_logo.png"
                  alt="KITS Akshar Institute of Technology Logo"
                  className="w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 object-contain shrink-0 drop-shadow-xs"
                />

                {/* Subtle Vertical Divider */}
                <div className="w-[1.5px] h-12 sm:h-16 md:h-18 bg-slate-300 shrink-0" />

                {/* Center: Institutional Typography */}
                <div className="text-left flex flex-col justify-center">
                  <div className="text-base sm:text-xl md:text-2xl font-black tracking-tight leading-tight font-sans">
                    <span className="text-[#C8102E]">KITS</span>{' '}
                    <span className="text-[#003366]">AKSHAR</span>
                  </div>
                  <span className="block text-xs sm:text-sm md:text-base font-semibold text-[#003366] leading-tight font-sans mt-0.5">
                    Institute of Technology
                  </span>
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <div className="h-[1.5px] w-4 sm:w-6 md:w-8 bg-[#C8102E]" />
                    <span className="block text-[10px] sm:text-xs md:text-sm font-extrabold text-[#C8102E] tracking-[0.25em] sm:tracking-[0.3em] uppercase mt-1 font-sans">
                    AUTONOMOUS
                  </span>
                    <div className="h-[1.5px] w-4 sm:w-6 md:w-8 bg-[#C8102E]" />
                  </div>
                </div>

                {/* Subtle Vertical Divider */}
                <div className="w-[1.5px] h-12 sm:h-16 md:h-18 bg-slate-300 shrink-0" />

                {/* Right: NAAC A-Grade Logo */}
                <div className="shrink-0 flex items-center justify-center">
                  <img
                    src="/naac_a_logo.png"
                    alt="NAAC Accredited Grade A"
                    className="w-20 sm:w-24 md:w-28 lg:w-32 h-auto object-contain shrink-0 drop-shadow-xs"
                  />
                </div>
              </div>
            </motion.div>

            {/* 2. Middle Section: Large EVALIX Wordmark & Subtitle */}
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5, delay: prefersReducedMotion ? 0 : 0.2, ease: easeCurve }}
              className="relative z-10 my-auto py-4 sm:py-8 md:py-12"
            >
              <h1 className="text-6xl sm:text-8xl md:text-9xl lg:text-[132px] font-black italic tracking-tight font-sans leading-none select-none">
                <span className="text-[#003366]">EVALI</span>
                <span className="text-[#C8102E]">X</span>
              </h1>

              {/* Dual Curved Swoosh Underline */}
              <WordmarkSwoosh />

              {/* Stage 1 Subtitle & Tagline */}
              <motion.div
                initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: prefersReducedMotion ? 0 : 0.4, ease: easeCurve }}
                className="mt-4 sm:mt-6 space-y-1.5 sm:space-y-2"
              >
                <p className="text-xs sm:text-sm md:text-base lg:text-lg font-black tracking-[0.2em] sm:tracking-[0.28em] uppercase text-[#003366] font-sans">
                  STUDENT ASSESSMENT PLATFORM
                </p>
                <p className="text-[11px] sm:text-xs md:text-sm font-bold tracking-[0.25em] sm:tracking-[0.32em] uppercase text-[#C8102E] font-sans">
                  ASSESS | ANALYZE | ACHIEVE
                </p>
              </motion.div>
            </motion.div>

            {/* 4. Bottom Controls: Next Button & Two-Dot Stage Indicator */}
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: prefersReducedMotion ? 0 : 0.6, ease: easeCurve }}
              className="relative z-20 pb-4 sm:pb-6 flex flex-col items-center gap-3 sm:gap-4"
            >
              {/* Next Action Button */}
              <button
                type="button"
                onClick={handleNext}
                disabled={isTransitioning}
                className="inline-flex items-center gap-2 px-8 sm:px-10 py-2.5 sm:py-3.5 rounded-2xl bg-[#003366] hover:bg-[#002244] text-white text-xs sm:text-sm md:text-base font-bold shadow-md hover:shadow-xl transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                aria-label="Continue to Stage 2"
              >
                <span>Next</span>
                <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>

              {/* Two-Dot Indicator (Dot 1 Active) */}
              <div className="flex items-center justify-center gap-2.5" aria-label="Stage 1 of 2">
                <div
                  className="w-3 h-3 rounded-full bg-[#C8102E] shadow-xs"
                  title="Stage 1 (Active)"
                />
                <button
                  type="button"
                  onClick={handleNext}
                  className="w-2.5 h-2.5 rounded-full bg-slate-300 hover:bg-slate-400 transition-colors cursor-pointer"
                  title="Go to Stage 2"
                  aria-label="Advance to Stage 2"
                />
              </div>
            </motion.div>
          </motion.div>
        ) : (
          /* ========================================================================= */
          /* STAGE 2 — FULL-SCREEN ASSESSMENT WELCOME & HIGHLIGHT CARDS                */
          /* ========================================================================= */
          <motion.div
            key="stage-2"
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 30 }}
            animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, x: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 30 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.35, ease: easeCurve }}
            className="relative w-full h-full min-h-full flex-1 flex flex-col justify-between p-6 sm:p-10 md:p-14 text-center z-10"
          >
            {/* Viewport Edge Corner Accents */}
            <TopLeftCornerAccent variant="redOnly" />
            <BottomRightCornerAccent />

            {/* 1. Top Section: Brand Kicker & Main Welcome Heading */}
            <div className="relative z-10 space-y-2 sm:space-y-3 pt-2 sm:pt-4 md:pt-6">
              {/* Brand Kicker: — KITSA • EVALIX — */}
              <motion.div
                initial={prefersReducedMotion ? false : { opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, ease: easeCurve }}
                className="flex items-center justify-center gap-2 sm:gap-3"
              >
                <div className="h-[2px] w-12 sm:w-20 bg-gradient-to-r from-transparent to-[#C8102E] rounded-full" />
                <span className="text-xs sm:text-sm md:text-base font-black tracking-widest text-[#003366] uppercase">
                  KITSA &bull; EVALIX
                </span>
                <div className="h-[2px] w-12 sm:w-20 bg-gradient-to-l from-transparent to-[#C8102E] rounded-full" />
              </motion.div>

              {/* Main Heading */}
              <motion.h1
                initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: prefersReducedMotion ? 0 : 0.1, ease: easeCurve }}
                className="text-3xl sm:text-5xl md:text-6xl font-black tracking-tight text-[#003366] font-sans"
              >
                Welcome to <span className="text-[#C8102E]">KITSA-EVALIX</span>
              </motion.h1>

              {/* Supporting Description */}
              <motion.p
                initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: prefersReducedMotion ? 0 : 0.2, ease: easeCurve }}
                className="text-sm sm:text-base md:text-lg text-slate-600 font-medium max-w-xl mx-auto leading-relaxed"
              >
                Take assessments, track your performance, and achieve academic excellence.
              </motion.p>
            </div>

            {/* 2. Middle Section: Three Feature Cards Grid */}
            <div className="relative z-10 grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6 md:gap-8 max-w-4xl mx-auto w-full px-2 sm:px-6 my-auto py-6 sm:py-8">
              {/* Card 1: Skill Evaluation */}
              <motion.div
                initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: prefersReducedMotion ? 0 : 0.25, ease: easeCurve }}
                className="p-5 sm:p-7 md:p-8 rounded-2xl sm:rounded-3xl bg-white border border-slate-200/80 shadow-[0_4px_24px_rgba(0,0,0,0.04)] hover:shadow-xl hover:border-slate-300 transition-all duration-300 text-center flex flex-col items-center justify-center space-y-3 sm:space-y-4"
              >
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-blue-50/70 flex items-center justify-center text-[#003366]">
                  <SkillEvaluationIcon />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base md:text-lg font-bold text-[#003366]">
                    Skill Evaluation
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 font-medium mt-1">
                    Structured Assessments
                  </p>
                </div>
              </motion.div>

              {/* Card 2: Performance Tracking */}
              <motion.div
                initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: prefersReducedMotion ? 0 : 0.35, ease: easeCurve }}
                className="p-5 sm:p-7 md:p-8 rounded-2xl sm:rounded-3xl bg-white border border-slate-200/80 shadow-[0_4px_24px_rgba(0,0,0,0.04)] hover:shadow-xl hover:border-slate-300 transition-all duration-300 text-center flex flex-col items-center justify-center space-y-3 sm:space-y-4"
              >
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-red-50/60 flex items-center justify-center text-[#C8102E]">
                  <PerformanceTrackingIcon />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base md:text-lg font-bold text-[#003366]">
                    Performance Tracking
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 font-medium mt-1">
                    Detailed Scores & Reports
                  </p>
                </div>
              </motion.div>

              {/* Card 3: Live Leaderboard */}
              <motion.div
                initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: prefersReducedMotion ? 0 : 0.45, ease: easeCurve }}
                className="p-5 sm:p-7 md:p-8 rounded-2xl sm:rounded-3xl bg-white border border-slate-200/80 shadow-[0_4px_24px_rgba(0,0,0,0.04)] hover:shadow-xl hover:border-slate-300 transition-all duration-300 text-center flex flex-col items-center justify-center space-y-3 sm:space-y-4"
              >
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-amber-50/60 flex items-center justify-center text-amber-600">
                  <LiveLeaderboardIcon />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base md:text-lg font-bold text-[#003366]">
                    Live Leaderboard
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 font-medium mt-1">
                    Compete in Real Time
                  </p>
                </div>
              </motion.div>
            </div>

            {/* 3. Bottom Section: Enter Assessments Button & Two-Dot Stage Indicator */}
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: prefersReducedMotion ? 0 : 0.55, ease: easeCurve }}
              className="relative z-20 pb-4 sm:pb-6 space-y-3 sm:space-y-4"
            >
              {/* Primary Action Button */}
              <button
                type="button"
                onClick={handleEnterAssessments}
                className="w-full max-w-xs sm:max-w-md mx-auto py-3.5 sm:py-4 px-10 rounded-2xl bg-[#C8102E] hover:bg-[#A80D26] text-white font-bold text-sm sm:text-base md:text-lg tracking-wide flex items-center justify-center gap-3 shadow-xl shadow-red-600/25 active:scale-95 transition-all duration-200 cursor-pointer"
                aria-label="Enter Assessments Directory"
              >
                <span>Enter Assessments</span>
                <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>

              {/* Stage Indicators & Back Action */}
              <div className="flex items-center justify-center gap-4">
                <button
                  type="button"
                  onClick={handleBack}
                  className="text-xs sm:text-sm font-bold text-slate-400 hover:text-[#003366] flex items-center gap-1 transition-colors cursor-pointer mr-1"
                  aria-label="Return to Stage 1"
                >
                  <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  <span>Back</span>
                </button>

                <div className="flex items-center justify-center gap-2.5" aria-label="Stage 2 of 2">
                  <button
                    type="button"
                    onClick={handleBack}
                    className="w-2.5 h-2.5 rounded-full bg-slate-300 hover:bg-slate-400 transition-colors cursor-pointer"
                    title="Go to Stage 1"
                    aria-label="Return to Stage 1"
                  />
                  <div
                    className="w-3 h-3 rounded-full bg-[#C8102E] shadow-xs"
                    title="Stage 2 (Active)"
                  />
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
