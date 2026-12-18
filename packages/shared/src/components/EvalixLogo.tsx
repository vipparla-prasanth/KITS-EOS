import React from 'react';
import { EVALIX_BRAND } from '../constants/branding';

export type EvalixLogoSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | number;
export type EvalixLogoVariant = 'emblem' | 'full' | 'horizontal';
export type EvalixLogoShape = 'circle' | 'rounded' | 'square' | 'none';

export interface EvalixLogoProps {
  /**
   * Predefined size or numeric pixel dimension.
   * - 'xs': 24px (w-6 h-6)
   * - 'sm': 32px (w-8 h-8)
   * - 'md': 40px (w-10 h-10) — Standard sidebar / header badge
   * - 'lg': 48px (w-12 h-12)
   * - 'xl': 64px (w-16 h-16)
   * - '2xl': 80px (w-20 h-20)
   * - number: custom width & height in pixels
   * @default 'md'
   */
  size?: EvalixLogoSize;

  /**
   * Logo display variant:
   * - 'emblem': The 3D metallic and crimson swoosh "E" emblem, centered and scaled for 1:1 badges.
   * - 'full': The complete official square artwork with wordmark, platform subtitle, and book symbol.
   * - 'horizontal': The official logo/emblem alongside styled institutional typography and KITSA badge.
   * @default 'emblem'
   */
  variant?: EvalixLogoVariant;

  /**
   * Container clipping shape:
   * - 'circle': Perfectly circular 1:1 container with border-radius: 50%
   * - 'rounded': Squircle with rounded-xl / rounded-2xl
   * - 'square': Square with subtle rounded-md
   * - 'none': Unclipped
   * @default 'rounded'
   */
  shape?: EvalixLogoShape;

  /**
   * Optional custom logo image URL override. Defaults to '/evalix_logo.png'.
   */
  src?: string;

  /**
   * Alternative text for accessibility.
   * @default 'EVALIX — Student Assessment Platform'
   */
  alt?: string;

  /**
   * Subtitle text for horizontal variant.
   * @default 'Student Assessment Platform'
   */
  subtitle?: string;

  /**
   * Tagline or institution badge for horizontal variant.
   * @default 'KITSA'
   */
  institutionBadge?: string;

  /**
   * Additional className applied to the root container.
   */
  className?: string;

  /**
   * Additional className applied to the inner image element.
   */
  imgClassName?: string;

  /**
   * Whether to include a subtle border ring around the logo container.
   * @default false
   */
  bordered?: boolean;

  /**
   * Optional click handler (e.g. for navigating to dashboard).
   */
  onClick?: () => void;
}

const SIZE_MAP: Record<string, { sizeClass: string; px: number; textSize: string; subTextSize: string }> = {
  xs: { sizeClass: 'w-6 h-6', px: 24, textSize: 'text-xs', subTextSize: 'text-[9px]' },
  sm: { sizeClass: 'w-8 h-8', px: 32, textSize: 'text-sm', subTextSize: 'text-[9px]' },
  md: { sizeClass: 'w-10 h-10', px: 40, textSize: 'text-base', subTextSize: 'text-[10px]' },
  lg: { sizeClass: 'w-12 h-12', px: 48, textSize: 'text-lg', subTextSize: 'text-[11px]' },
  xl: { sizeClass: 'w-16 h-16', px: 64, textSize: 'text-xl', subTextSize: 'text-xs' },
  '2xl': { sizeClass: 'w-20 h-20', px: 80, textSize: 'text-2xl', subTextSize: 'text-xs' },
};

/**
 * Official EVALIX Logo Component
 *
 * Implements the official EVALIX Student Assessment Platform branding with:
 * - 1:1 circular clipping (border-radius: 50%) centering on the recognizable 3D emblem
 * - Complete aspect-ratio preserved artwork
 * - Responsive horizontal layouts with institutional distinction
 */
export const EvalixLogo: React.FC<EvalixLogoProps> = ({
  size = 'md',
  variant = 'emblem',
  shape = 'rounded',
  src = '/evalix_logo.png',
  alt = 'EVALIX — Student Assessment Platform',
  subtitle = 'Assessment Platform',
  institutionBadge = 'KITSA',
  className = '',
  imgClassName = '',
  bordered = false,
  onClick,
}) => {
  const isCustomNumeric = typeof size === 'number';
  const sizeConfig = !isCustomNumeric ? SIZE_MAP[size] || SIZE_MAP.md : null;

  // Determine container dimensions and consistent rounded-square corner curvature (22% squircle radius)
  const roundedRadiusPx = isCustomNumeric
    ? Math.max(6, Math.round((size as number) * 0.22))
    : size === 'xs'
    ? 6
    : size === 'sm'
    ? 8
    : size === 'md'
    ? 12
    : size === 'lg'
    ? 14
    : size === 'xl'
    ? 16
    : 20;

  const containerStyle: React.CSSProperties = {
    ...(isCustomNumeric ? { width: `${size}px`, height: `${size}px` } : {}),
    ...(shape === 'rounded' || shape === 'circle'
      ? { borderRadius: `${roundedRadiusPx}px`, aspectRatio: '1 / 1' }
      : shape === 'square'
      ? { borderRadius: '6px', aspectRatio: '1 / 1' }
      : { aspectRatio: '1 / 1' }),
  };

  const sizeClass = isCustomNumeric ? 'aspect-square' : `${sizeConfig?.sizeClass} aspect-square`;

  // Determine shape classes (rounded-square container across all breakpoints)
  const shapeClass =
    shape === 'rounded' || shape === 'circle'
      ? size === 'xs' || size === 'sm'
        ? 'rounded-lg'
        : size === 'xl' || size === '2xl' || (typeof size === 'number' && size >= 64)
        ? 'rounded-2xl'
        : 'rounded-xl'
      : shape === 'square'
      ? 'rounded-md'
      : '';

  // Background and border styles for the logo container
  const borderClass = bordered
    ? 'ring-1 ring-slate-800/15 shadow-xs'
    : '';

  // Image transformation and positioning depending on variant
  // 'emblem' centers on the 3D metallic E with crimson swooshes in the upper portion
  // with scale(1.25) to preserve comfortable padding from container edges without cropping
  const imgStyle: React.CSSProperties =
    variant === 'emblem'
      ? {
          objectFit: 'cover',
          objectPosition: 'center 32%',
          transform: 'scale(1.25)',
          transformOrigin: 'center 32%',
          width: '100%',
          height: '100%',
        }
      : {
          objectFit: 'contain',
          padding: '3px',
          width: '100%',
          height: '100%',
        };

  const imageElement = (
    <div
      style={containerStyle}
      className={`relative shrink-0 overflow-hidden bg-black flex items-center justify-center select-none ${sizeClass} ${shapeClass} ${borderClass} ${
        onClick ? 'cursor-pointer hover:opacity-95 transition' : ''
      }`}
      onClick={onClick}
    >
      <img
        src={src}
        alt={alt}
        style={imgStyle}
        className={`w-full h-full block ${imgClassName}`}
        loading="eager"
        decoding="async"
      />
    </div>
  );

  if (variant === 'horizontal') {
    return (
      <div
        className={`inline-flex items-center space-x-3 select-none ${onClick ? 'cursor-pointer' : ''} ${className}`}
        onClick={onClick}
      >
        {imageElement}
        <div className="flex flex-col min-w-0">
          <div className="flex items-center space-x-1.5 flex-wrap">
            <span
              className={`font-black text-[#003366] tracking-tight leading-none ${
                sizeConfig?.textSize || 'text-base'
              }`}
            >
              {EVALIX_BRAND.name}
            </span>
            {institutionBadge && (
              <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-red-50 text-[#C8102E] border border-red-200 uppercase leading-none">
                {institutionBadge}
              </span>
            )}
          </div>
          {subtitle && (
            <p
              className={`font-bold text-slate-400 tracking-wider uppercase leading-snug mt-0.5 truncate ${
                sizeConfig?.subTextSize || 'text-[10px]'
              }`}
            >
              {subtitle}
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`inline-block ${className}`} onClick={onClick}>
      {imageElement}
    </div>
  );
};

export default EvalixLogo;
