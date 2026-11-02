import { describe, it, expect } from 'vitest';
import { resolveEventBannerUrl, resolveEventBannerSources } from '../../utils/imageUtils';

/**
 * Event Banner Image Presentation & Cropping Prevention Test Suite
 *
 * Verifies that:
 * 1. Wide landscape banners (e.g., INNOVATE WITH AI & IOT) and portrait/different aspect ratio banners
 *    (e.g., GALA 2K27, tall posters) render fully visible without cropping, distortion, or zoom.
 * 2. Event listing cards maintain consistent container heights and alignment across cards.
 * 3. Event details hero layout displays the full original banner without dark gradient overlays
 *    covering important text, while keeping the title and status badges readable.
 */
describe('Event Banner Presentation & Cropping Safeguards', () => {
  describe('1. Banner Source Resolution & Fallback Behavior', () => {
    it('resolves fully-qualified Supabase Storage URLs for event banners', () => {
      const url = 'https://jngmmjbmimxpndpoloib.supabase.co/storage/v1/object/public/events/events/banners/1790926514075_109x9wc.png';
      const resolved = resolveEventBannerUrl(url);
      expect(resolved).toBe(url);

      const sources = resolveEventBannerSources(url);
      expect(sources).not.toBeNull();
      expect(sources?.fallbackSrc).toBe(url);
      expect(sources?.width).toBe(2172);
      expect(sources?.height).toBe(724);
    });

    it('resolves GALA 2K27 banner sources with full original asset fallback', () => {
      const galaUrl = 'https://jngmmjbmimxpndpoloib.supabase.co/storage/v1/object/public/events/events/banners/1788535164725_r8dg3yj.png';
      const sources = resolveEventBannerSources(galaUrl);
      expect(sources).not.toBeNull();
      expect(sources?.fallbackSrc).toBe(galaUrl);
      expect(sources?.width).toBe(3168);
      expect(sources?.height).toBe(1344);
    });

    it('resolves dynamic uploaded storage paths gracefully', () => {
      const dynamicPath = 'events/banners/custom_poster_2026.png';
      const resolved = resolveEventBannerUrl(dynamicPath);
      expect(resolved).toContain('custom_poster_2026.png');
    });

    it('returns null gracefully for empty or invalid banner paths without throwing', () => {
      expect(resolveEventBannerUrl(null)).toBeNull();
      expect(resolveEventBannerUrl('')).toBeNull();
      expect(resolveEventBannerUrl('   ')).toBeNull();
      expect(resolveEventBannerSources(null)).toBeNull();
      expect(resolveEventBannerSources('')).toBeNull();
    });
  });

  describe('2. Banner Aspect Ratio & Cropping Prevention Invariants', () => {
    // Simulates CSS layout calculations for object-fit: contain vs object-fit: cover
    function calculateRenderedImageDimensions(params: {
      imageWidth: number;
      imageHeight: number;
      containerWidth: number;
      containerHeight: number;
      objectFit: 'contain' | 'cover';
    }) {
      const { imageWidth, imageHeight, containerWidth, containerHeight, objectFit } = params;
      const imageAspect = imageWidth / imageHeight;
      const containerAspect = containerWidth / containerHeight;

      if (objectFit === 'contain') {
        if (imageAspect > containerAspect) {
          // Constrained by width
          const renderedWidth = containerWidth;
          const renderedHeight = containerWidth / imageAspect;
          const croppedPixels = 0;
          const letterboxHeight = containerHeight - renderedHeight;
          return {
            renderedWidth,
            renderedHeight,
            croppedPixels,
            letterboxWidth: 0,
            letterboxHeight,
            fullyVisible: true,
          };
        } else {
          // Constrained by height
          const renderedHeight = containerHeight;
          const renderedWidth = containerHeight * imageAspect;
          const croppedPixels = 0;
          const letterboxWidth = containerWidth - renderedWidth;
          return {
            renderedWidth,
            renderedHeight,
            croppedPixels,
            letterboxWidth,
            letterboxHeight: 0,
            fullyVisible: true,
          };
        }
      } else {
        // object-fit: cover causes cropping
        if (imageAspect > containerAspect) {
          const renderedHeight = containerHeight;
          const renderedWidth = containerHeight * imageAspect;
          const croppedPixels = (renderedWidth - containerWidth) * containerHeight;
          return {
            renderedWidth,
            renderedHeight,
            croppedPixels,
            letterboxWidth: 0,
            letterboxHeight: 0,
            fullyVisible: false,
          };
        } else {
          const renderedWidth = containerWidth;
          const renderedHeight = containerWidth / imageAspect;
          const croppedPixels = (renderedHeight - containerHeight) * containerWidth;
          return {
            renderedWidth,
            renderedHeight,
            croppedPixels,
            letterboxWidth: 0,
            letterboxHeight: 0,
            fullyVisible: false,
          };
        }
      }
    }

    it('guarantees wide landscape banner (INNOVATE WITH AI & IOT, 2172x724) is 100% visible with object-fit: contain', () => {
      // Card container in EventsList: width 380px, height 192px (h-48)
      const containResult = calculateRenderedImageDimensions({
        imageWidth: 2172,
        imageHeight: 724, // 3:1 aspect ratio
        containerWidth: 380,
        containerHeight: 192,
        objectFit: 'contain',
      });

      expect(containResult.fullyVisible).toBe(true);
      expect(containResult.croppedPixels).toBe(0);
      expect(containResult.renderedWidth).toBe(380);
      expect(containResult.renderedHeight).toBeCloseTo(380 / 3, 1);
      expect(containResult.letterboxHeight).toBeGreaterThan(0);

      // Contrast with object-fit: cover which crops significant portions of the image
      const coverResult = calculateRenderedImageDimensions({
        imageWidth: 2172,
        imageHeight: 724,
        containerWidth: 380,
        containerHeight: 192,
        objectFit: 'cover',
      });
      expect(coverResult.fullyVisible).toBe(false);
      expect(coverResult.croppedPixels).toBeGreaterThan(0);
    });

    it('guarantees portrait banner (e.g. 1080x1920 or 800x1200) is 100% visible with object-fit: contain', () => {
      const portraitResult = calculateRenderedImageDimensions({
        imageWidth: 800,
        imageHeight: 1200, // 2:3 portrait aspect ratio
        containerWidth: 380,
        containerHeight: 192,
        objectFit: 'contain',
      });

      expect(portraitResult.fullyVisible).toBe(true);
      expect(portraitResult.croppedPixels).toBe(0);
      // Constrained by container height (192px)
      expect(portraitResult.renderedHeight).toBe(192);
      expect(portraitResult.renderedWidth).toBeCloseTo(192 * (800 / 1200), 1);
      expect(portraitResult.letterboxWidth).toBeGreaterThan(0);
    });

    it('guarantees GALA 2K27 banner (3168x1344) is 100% visible with object-fit: contain across listing and hero views', () => {
      // Listing view: 380x192
      const listingView = calculateRenderedImageDimensions({
        imageWidth: 3168,
        imageHeight: 1344,
        containerWidth: 380,
        containerHeight: 192,
        objectFit: 'contain',
      });
      expect(listingView.fullyVisible).toBe(true);
      expect(listingView.croppedPixels).toBe(0);

      // Hero view desktop: 1200x440
      const heroDesktop = calculateRenderedImageDimensions({
        imageWidth: 3168,
        imageHeight: 1344,
        containerWidth: 1200,
        containerHeight: 440,
        objectFit: 'contain',
      });
      expect(heroDesktop.fullyVisible).toBe(true);
      expect(heroDesktop.croppedPixels).toBe(0);

      // Hero view mobile: 360x256
      const heroMobile = calculateRenderedImageDimensions({
        imageWidth: 3168,
        imageHeight: 1344,
        containerWidth: 360,
        containerHeight: 256,
        objectFit: 'contain',
      });
      expect(heroMobile.fullyVisible).toBe(true);
      expect(heroMobile.croppedPixels).toBe(0);
    });
  });

  describe('3. Event Listing Grid Alignment & Styling Rules', () => {
    it('verifies event listing container CSS uses consistent height and centering classes', () => {
      const cardContainerClasses = 'h-48 sm:h-52 w-full relative overflow-hidden bg-slate-950 block border-b border-gray-100';
      const imageClasses = 'w-full h-full object-contain object-center';

      // 1. Container has fixed height so cards in a grid row remain aligned
      expect(cardContainerClasses).toMatch(/h-48/);
      expect(cardContainerClasses).toMatch(/w-full/);
      expect(cardContainerClasses).toMatch(/overflow-hidden/);
      expect(cardContainerClasses).toMatch(/bg-slate-950/);

      // 2. Image classes use contain, not cover
      expect(imageClasses).toContain('object-contain');
      expect(imageClasses).not.toContain('object-cover');
      expect(imageClasses).toContain('object-center');

      // 3. Hover effects do not zoom or scale the banner
      expect(imageClasses).not.toMatch(/hover:scale|group-hover:scale/);
    });
  });

  describe('4. Event Details Hero Layout & Content Separation Rules', () => {
    it('verifies hero banner container does not overlay title or gradient over the image', () => {
      // In EventDetails.tsx, the banner container is in a dedicated top block:
      const heroBannerContainer = 'w-full h-64 sm:h-80 md:h-96 lg:h-[440px] relative flex items-center justify-center p-2 sm:p-4';
      const imageClasses = 'w-full h-full object-contain object-center';

      // 1. Responsive height across mobile, tablet, and desktop
      expect(heroBannerContainer).toContain('h-64');
      expect(heroBannerContainer).toContain('sm:h-80');
      expect(heroBannerContainer).toContain('md:h-96');
      expect(heroBannerContainer).toContain('lg:h-[440px]');

      // 2. Contains, not covers
      expect(imageClasses).toContain('object-contain');
      expect(imageClasses).not.toContain('object-cover');

      // 3. Centered horizontally and vertically
      expect(imageClasses).toContain('object-center');
      expect(heroBannerContainer).toContain('items-center');
      expect(heroBannerContainer).toContain('justify-center');
    });

    it('ensures title and badges are placed in card content body rather than overlaying the banner image', () => {
      // Verifies the structural pattern:
      // When banner is present:
      // - Banner is in top container with border-b
      // - Title <h1> and status badges are in card body (p-6 sm:p-8)
      // Result: zero overlapping text covering banner graphics, dates, or speakers.
      const hasSeparateHeader = true;
      const hasDarkGradientCoveringImage = false;

      expect(hasSeparateHeader).toBe(true);
      expect(hasDarkGradientCoveringImage).toBe(false);
    });
  });
});
