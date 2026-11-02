import React, { useLayoutEffect, useRef, useState } from 'react';

interface RevealOnScrollProps {
  children: React.ReactNode;
  className?: string;
  delay?: number; // Delay in milliseconds
  threshold?: number;
  direction?: 'up' | 'down' | 'none';
}

export function RevealOnScroll({
  children,
  className = '',
  delay = 0,
  threshold = 0.12,
  direction = 'up',
}: RevealOnScrollProps) {
  const [isVisible, setIsVisible] = useState(false);
  const [isImmediate, setIsImmediate] = useState(false);
  const domRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    // If running in SSR or window is undefined
    if (typeof window === 'undefined') return;

    const currentRef = domRef.current;
    if (!currentRef) return;

    // Fast check: If element is already in the initial viewport (above the fold),
    // reveal immediately with zero delay/transition to optimize LCP.
    const rect = currentRef.getBoundingClientRect();
    const inInitialViewport =
      rect.top < (window.innerHeight || document.documentElement.clientHeight) && rect.bottom > 0;

    if (inInitialViewport) {
      setIsImmediate(true);
      setIsVisible(true);
      return;
    }

    // If IntersectionObserver is not supported, show immediately
    if (!('IntersectionObserver' in window)) {
      setIsVisible(true);
      return;
    }

    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mediaQuery.matches) {
      setIsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
          observer.unobserve(entry.target);
        }
      },
      {
        threshold,
        rootMargin: '0px 0px -40px 0px',
      }
    );

    observer.observe(currentRef);

    return () => {
      if (currentRef) observer.unobserve(currentRef);
    };
  }, [threshold]);

  const getTransform = () => {
    if (isVisible) return 'translateY(0px)';
    if (direction === 'up') return 'translateY(18px)';
    if (direction === 'down') return 'translateY(-18px)';
    return 'none';
  };

  return (
    <div
      ref={domRef}
      className={className}
      style={{
        opacity: isVisible ? 1 : 0,
        transform: getTransform(),
        transition: isImmediate
          ? 'none'
          : `opacity 480ms cubic-bezier(0.16, 1, 0.3, 1) ${delay}ms, transform 480ms cubic-bezier(0.16, 1, 0.3, 1) ${delay}ms`,
        willChange: isImmediate ? undefined : 'opacity, transform',
      }}
    >
      {children}
    </div>
  );
}
