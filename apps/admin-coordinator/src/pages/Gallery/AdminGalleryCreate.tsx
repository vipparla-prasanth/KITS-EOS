import { useState, useRef, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  UploadCloud,
  X,
  Star,
  CheckCircle2,
  AlertCircle,
  Loader2
} from 'lucide-react';
import {
  adminCreateGallery,
  adminUploadGalleryImages,
  validateGalleryImageFile,
  type UploadProgressInfo
} from '@kits-eos/shared';

interface SelectedFileItem {
  id: string;
  file: File;
  previewUrl: string;
  error?: string;
  isCover: boolean;
}

export function AdminGalleryCreate() {
  const navigate = useNavigate();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressInfo | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Revoke object URLs on component unmount
  useEffect(() => {
    return () => {
      selectedFiles.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  const handleFilesAdded = (incomingFiles: FileList | File[]) => {
    setGeneralError(null);
    const newItems: SelectedFileItem[] = [];

    Array.from(incomingFiles).forEach((file, index) => {
      const validation = validateGalleryImageFile(file);
      const previewUrl = URL.createObjectURL(file);
      const isFirstEver = selectedFiles.length === 0 && index === 0;

      newItems.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl,
        error: validation.valid ? undefined : validation.error,
        isCover: isFirstEver
      });
    });

    setSelectedFiles((prev) => {
      const combined = [...prev, ...newItems];
      // Ensure at least one item is marked as cover
      if (!combined.some((item) => item.isCover && !item.error) && combined.length > 0) {
        const firstValid = combined.find((item) => !item.error);
        if (firstValid) firstValid.isCover = true;
      }
      return combined;
    });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesAdded(e.dataTransfer.files);
    }
  };

  const handleRemoveFile = (id: string) => {
    setSelectedFiles((prev) => {
      const itemToRemove = prev.find((item) => item.id === id);
      if (itemToRemove) {
        URL.revokeObjectURL(itemToRemove.previewUrl);
      }
      const filtered = prev.filter((item) => item.id !== id);
      // If we removed the cover, reassign to the first valid image
      if (itemToRemove?.isCover && filtered.length > 0) {
        const nextValid = filtered.find((i) => !i.error) || filtered[0];
        if (nextValid) nextValid.isCover = true;
      }
      return filtered;
    });
  };

  const handleSetCover = (id: string) => {
    setSelectedFiles((prev) =>
      prev.map((item) => ({
        ...item,
        isCover: item.id === id
      }))
    );
  };

  const handleSubmit = async (publishImmediately: boolean) => {
    const trimmedTitle = title.trim();
    const trimmedDesc = description.trim();

    if (!trimmedTitle || trimmedTitle.length < 2) {
      setGeneralError('Please enter a valid gallery title (at least 2 characters).');
      return;
    }

    if (!trimmedDesc || trimmedDesc.length < 5) {
      setGeneralError('Please enter a meaningful event description (at least 5 characters).');
      return;
    }

    const validFiles = selectedFiles.filter((item) => !item.error);
    if (validFiles.length === 0) {
      setGeneralError('Please upload at least one valid photograph (JPEG, PNG, or WebP).');
      return;
    }

    try {
      setIsSubmitting(true);
      setGeneralError(null);

      // 1. Create gallery record in draft or published status
      const createdGallery = await adminCreateGallery(
        trimmedTitle,
        trimmedDesc,
        publishImmediately ? 'published' : 'draft'
      );

      // 2. Identify the selected cover index among valid files
      const coverIndex = validFiles.findIndex((item) => item.isCover);
      const finalCoverIndex = coverIndex >= 0 ? coverIndex : 0;

      // 3. Upload photographs with batched controlled concurrency (3 parallel)
      await adminUploadGalleryImages(
        createdGallery.id,
        validFiles.map((item) => item.file),
        {
          coverIndex: finalCoverIndex,
          publish: publishImmediately,
          concurrency: 3,
          onProgress: (info) => setUploadProgress(info)
        }
      );

      // Clean up object URLs
      selectedFiles.forEach((item) => URL.revokeObjectURL(item.previewUrl));

      // Navigate to the gallery management details page
      navigate(`/admin/gallery/${createdGallery.id}`, {
        state: { message: `Gallery "${trimmedTitle}" created successfully!` }
      });
    } catch (err: any) {
      console.error('[AdminGalleryCreate] Submission error:', err);
      setGeneralError(err?.message || 'Failed to create gallery or upload photographs.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const validCount = selectedFiles.filter((item) => !item.error).length;
  const invalidCount = selectedFiles.filter((item) => item.error).length;

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-16 font-sans">
      {/* Top Header */}
      <div className="flex items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-gray-200/90 shadow-2xs">
        <div className="flex items-center gap-3">
          <Link
            to="/admin/gallery"
            className="p-2 text-gray-500 hover:text-gray-900 rounded-xl hover:bg-gray-100 transition cursor-pointer"
            title="Back to Galleries"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
              Create New <span className="text-kits-red">Gallery</span>
            </h1>
            <p className="text-xs text-gray-500 font-medium">
              Upload multiple photographs and publish an institutional event collection.
            </p>
          </div>
        </div>

        <Link
          to="/admin/gallery"
          className="text-xs font-bold text-gray-500 hover:text-gray-900 px-3 py-1.5 rounded-lg hover:bg-gray-100 transition"
        >
          Cancel
        </Link>
      </div>

      {/* General Error Banner */}
      {generalError && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-800 flex items-start gap-3">
          <AlertCircle className="h-4 w-4 text-kits-red shrink-0 mt-0.5" />
          <span className="leading-relaxed font-medium">{generalError}</span>
        </div>
      )}

      {/* Main Creation Form */}
      <div className="bg-white rounded-3xl border border-gray-200/90 p-6 sm:p-8 shadow-2xs space-y-6">
        {/* Field 1: Title */}
        <div className="space-y-1.5">
          <label className="block text-xs font-black uppercase tracking-wider text-gray-700">
            Event / Gallery Name <span className="text-kits-red">*</span>
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={isSubmitting}
            maxLength={150}
            placeholder="e.g. National Technical Symposium — VIBRANCE 2026"
            className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold text-gray-900 focus:outline-hidden focus:border-kits-blue focus:bg-white transition"
          />
          <div className="flex justify-between text-[11px] text-gray-400 font-medium">
            <span>Clear and recognizable institutional title</span>
            <span>{title.length}/150</span>
          </div>
        </div>

        {/* Field 2: Description */}
        <div className="space-y-1.5">
          <label className="block text-xs font-black uppercase tracking-wider text-gray-700">
            Event Description <span className="text-kits-red">*</span>
          </label>
          <textarea
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={isSubmitting}
            maxLength={1500}
            placeholder="Describe the highlights, key activities, venues, keynote speakers, or student achievements captured in this gallery..."
            className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-normal text-gray-900 focus:outline-hidden focus:border-kits-blue focus:bg-white transition leading-relaxed"
          />
          <div className="flex justify-between text-[11px] text-gray-400 font-medium">
            <span>Full overview displayed to students on the public portal</span>
            <span>{description.length}/1500</span>
          </div>
        </div>

        {/* Field 3: Upload Photographs Drop Zone */}
        <div className="space-y-3 pt-2 border-t border-gray-100">
          <div className="flex items-center justify-between">
            <label className="block text-xs font-black uppercase tracking-wider text-gray-700">
              Upload Photographs <span className="text-kits-red">*</span>
            </label>
            <span className="text-xs font-mono font-bold text-gray-500">
              {validCount} Ready {invalidCount > 0 && `• ${invalidCount} Invalid`}
            </span>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-3xl p-8 text-center cursor-pointer transition duration-200 ${
              dragOver
                ? 'border-kits-blue bg-blue-50/50'
                : 'border-gray-200 hover:border-kits-blue hover:bg-gray-50/60'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleFilesAdded(e.target.files);
                }
              }}
              className="hidden"
            />
            <div className="max-w-md mx-auto space-y-2">
              <div className="h-12 w-12 rounded-2xl bg-blue-50 text-kits-blue mx-auto flex items-center justify-center border border-blue-100">
                <UploadCloud className="h-6 w-6 text-kits-blue" />
              </div>
              <h4 className="text-sm font-black text-gray-900">
                Drag and drop photographs here, or{' '}
                <span className="text-kits-blue underline">browse files</span>
              </h4>
              <p className="text-xs text-gray-500 font-medium">
                Supports multiple images simultaneously (JPEG, PNG, WebP up to 10MB each).
              </p>
            </div>
          </div>
        </div>

        {/* Preview of Selected Images */}
        {selectedFiles.length > 0 && (
          <div className="space-y-3 pt-4 border-t border-gray-100">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-gray-700">
                Selected Images ({selectedFiles.length})
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isSubmitting}
                className="text-xs font-bold text-kits-blue hover:underline cursor-pointer"
              >
                + Add More Photographs
              </button>
            </div>

            <p className="text-[11px] text-gray-500 font-normal">
              Click the <Star className="h-3 w-3 inline text-amber-500 fill-amber-500" /> star button on any image to set it as the gallery cover photograph.
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
              {selectedFiles.map((item, index) => (
                <div
                  key={item.id}
                  className={`relative rounded-2xl overflow-hidden border-2 transition group ${
                    item.error
                      ? 'border-red-300 bg-red-50'
                      : item.isCover
                      ? 'border-amber-400 ring-2 ring-amber-200'
                      : 'border-gray-200 bg-gray-50'
                  }`}
                >
                  <div className="relative aspect-4/3 overflow-hidden bg-gray-100">
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      className="w-full h-full object-cover"
                    />

                    {/* Remove Button */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveFile(item.id);
                      }}
                      disabled={isSubmitting}
                      className="absolute top-1.5 right-1.5 p-1 rounded-lg bg-black/60 hover:bg-red-600 text-white transition cursor-pointer"
                      title="Remove image"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>

                    {/* Cover Button */}
                    {!item.error && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSetCover(item.id);
                        }}
                        disabled={isSubmitting}
                        className={`absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md text-[10px] font-black uppercase flex items-center gap-1 transition cursor-pointer backdrop-blur-md ${
                          item.isCover
                            ? 'bg-amber-500 text-white shadow-xs'
                            : 'bg-black/50 text-white hover:bg-black/80'
                        }`}
                        title="Set as Cover"
                      >
                        <Star className={`h-2.5 w-2.5 ${item.isCover ? 'fill-white' : ''}`} />
                        <span>{item.isCover ? 'Cover' : 'Set Cover'}</span>
                      </button>
                    )}
                  </div>

                  <div className="p-2.5 space-y-1">
                    <p className="text-[11px] font-bold text-gray-800 truncate" title={item.file.name}>
                      {item.file.name}
                    </p>
                    <div className="flex items-center justify-between text-[10px] text-gray-400 font-mono">
                      <span>{(item.file.size / 1024).toFixed(0)} KB</span>
                      <span>#{index + 1}</span>
                    </div>

                    {item.error && (
                      <p className="text-[10px] text-red-600 font-medium leading-tight">
                        {item.error}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Upload Progress Bar (when active) */}
        {isSubmitting && uploadProgress && (
          <div className="p-4 bg-blue-50 border border-blue-200 rounded-2xl space-y-2">
            <div className="flex items-center justify-between text-xs font-black text-kits-blue">
              <span>Uploading Photographs ({uploadProgress.completed}/{uploadProgress.total})...</span>
              <span className="font-mono">{uploadProgress.percent}%</span>
            </div>
            <div className="w-full bg-blue-200/80 rounded-full h-2 overflow-hidden">
              <div
                className="bg-kits-blue h-full transition-all duration-300"
                style={{ width: `${uploadProgress.percent}%` }}
              />
            </div>
            <p className="text-[11px] text-blue-700 truncate font-mono">
              Current: {uploadProgress.currentFilename}
            </p>
          </div>
        )}

        {/* Form Submission Actions */}
        <div className="pt-6 border-t border-gray-100 flex flex-col sm:flex-row items-center justify-end gap-3">
          <Link
            to="/admin/gallery"
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-700 text-center hover:bg-gray-50 transition"
          >
            Cancel
          </Link>

          <button
            type="button"
            onClick={() => handleSubmit(false)}
            disabled={isSubmitting}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-xs font-bold transition cursor-pointer disabled:opacity-50"
          >
            Save as Draft
          </button>

          <button
            type="button"
            onClick={() => handleSubmit(true)}
            disabled={isSubmitting}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-kits-red hover:bg-red-700 text-white text-xs font-bold shadow-md shadow-red-500/20 transition cursor-pointer disabled:opacity-50"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Creating & Uploading...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" />
                <span>Publish Gallery</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
