import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  X
} from 'lucide-react';
import {
  captureVideoFrameAsAvatar,
  formatCameraErrorMessage,
  processGalleryImageFile
} from '../../services/profilePhotoService';
import { createInitialsAvatarDataUri } from '../../data/teacherData';

interface ProfilePhotoModalProps {
  isOpen: boolean;
  currentAvatarUrl: string;
  userName: string;
  onClose: () => void;
  onPhotoSelected: (dataUrl: string) => Promise<void> | void;
}

type ModalMode = 'choose' | 'camera';

export const ProfilePhotoModal: React.FC<ProfilePhotoModalProps> = ({
  isOpen,
  currentAvatarUrl,
  userName,
  onClose,
  onPhotoSelected
}) => {
  const [mode, setMode] = useState<ModalMode>('choose');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isCameraLoading, setIsCameraLoading] = useState(false);
  const [isVideoReady, setIsVideoReady] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const deviceCaptureInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const activeRequestIdRef = useRef(0);

  const stopCameraStream = useCallback(() => {
    activeRequestIdRef.current += 1;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsVideoReady(false);
    setIsCameraLoading(false);
  }, []);

  const handleClose = useCallback(() => {
    stopCameraStream();
    setMode('choose');
    setErrorMessage(null);
    setCameraError(null);
    setIsProcessing(false);
    onClose();
  }, [onClose, stopCameraStream]);

  const startCamera = useCallback(
    async (preferredFacing: 'user' | 'environment') => {
      stopCameraStream();
      const requestId = activeRequestIdRef.current;
      setCameraError(null);
      setErrorMessage(null);
      setIsCameraLoading(true);
      setIsVideoReady(false);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setIsCameraLoading(false);
        setCameraError(formatCameraErrorMessage('UnsupportedError'));
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: preferredFacing },
            width: { ideal: 720 },
            height: { ideal: 720 }
          },
          audio: false
        });

        if (activeRequestIdRef.current !== requestId) {
          stream.getTracks().forEach((track) => {
            try {
              track.stop();
            } catch {}
          });
          return;
        }

        streamRef.current = stream;
        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.srcObject = stream;
          await videoEl.play().catch(() => {});
        }
        setIsCameraLoading(false);
      } catch (err: any) {
        if (activeRequestIdRef.current !== requestId) return;
        setIsCameraLoading(false);
        setCameraError(formatCameraErrorMessage(err?.name));
      }
    },
    [stopCameraStream]
  );

  useEffect(() => {
    if (!isOpen) {
      stopCameraStream();
      setMode('choose');
      setErrorMessage(null);
      setCameraError(null);
      setIsProcessing(false);
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, handleClose, stopCameraStream]);

  useEffect(() => {
    if (isOpen && mode === 'camera') {
      void startCamera(facingMode);
    } else if (mode !== 'camera') {
      stopCameraStream();
    }
  }, [isOpen, mode, facingMode, startCamera, stopCameraStream]);

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, [stopCameraStream]);

  if (!isOpen) return null;

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setCameraError(null);
    setIsProcessing(true);
    try {
      const dataUrl = await processGalleryImageFile(file);
      stopCameraStream();
      await onPhotoSelected(dataUrl);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not process the selected photo. Please try another image.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCaptureLivePhoto = async () => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    setCameraError(null);
    setIsProcessing(true);
    try {
      const dataUrl = captureVideoFrameAsAvatar(videoEl, {
        mirrorHorizontal: facingMode === 'user'
      });
      stopCameraStream();
      await onPhotoSelected(dataUrl);
    } catch (err: any) {
      setCameraError(err?.message || 'Could not capture photo. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  const fallbackAvatar = createInitialsAvatarDataUri(userName || 'User', '#4f46e5');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-photo-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="w-full max-w-md bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-[#1D263B] rounded-2xl shadow-2xl overflow-hidden text-slate-900 dark:text-[#F1F4FA]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-[#1D263B]">
          <div className="flex items-center gap-2.5">
            {mode === 'camera' && (
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setCameraError(null);
                  setMode('choose');
                }}
                aria-label="Back to photo options"
                className="p-1.5 rounded-lg text-slate-600 dark:text-[#8E99B2] hover:bg-slate-100 dark:hover:bg-[#141C2E] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <h2 id="profile-photo-modal-title" className="text-base font-bold tracking-tight">
              {mode === 'camera' ? 'Take Live Photo' : 'Update Profile Photo'}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close photo dialog"
            className="p-1.5 rounded-lg text-slate-500 dark:text-[#8E99B2] hover:bg-slate-100 dark:hover:bg-[#141C2E] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Hidden file inputs */}
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          aria-label="Choose profile photo from gallery"
          data-testid="profile-photo-gallery-input"
          className="sr-only"
        />
        <input
          ref={deviceCaptureInputRef}
          type="file"
          accept="image/*"
          capture="user"
          onChange={handleFileChange}
          aria-label="Capture profile photo using device camera"
          data-testid="profile-photo-capture-input"
          className="sr-only"
        />

        {/* Body */}
        {mode === 'choose' ? (
          <div className="p-6 space-y-5">
            <div className="flex flex-col items-center gap-3">
              <img
                src={currentAvatarUrl || fallbackAvatar}
                alt={userName}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  if (e.currentTarget.src !== fallbackAvatar) {
                    e.currentTarget.src = fallbackAvatar;
                  }
                }}
                className="w-24 h-24 rounded-2xl object-cover border border-slate-200 dark:border-[#1D263B] shadow-sm"
              />
              <p className="text-xs text-slate-600 dark:text-[#8E99B2] text-center max-w-xs">
                Choose a photo from your device gallery or take a live photo with your camera.
              </p>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-200"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3">
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => galleryInputRef.current?.click()}
                className="w-full flex items-center gap-3.5 p-3.5 rounded-xl bg-slate-50 dark:bg-[#141C2E] hover:bg-slate-100 dark:hover:bg-[#1B253B] border border-slate-200 dark:border-[#283450] text-left transition-colors cursor-pointer disabled:opacity-60"
              >
                <div className="w-10 h-10 rounded-lg bg-[#5C6AE0]/15 text-[#5C6AE0] dark:text-[#8B97EE] flex items-center justify-center shrink-0">
                  {isProcessing ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <ImageIcon className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-[#F1F4FA]">
                    Upload from Gallery
                  </div>
                  <div className="text-xs text-slate-600 dark:text-[#8E99B2]">
                    Select a JPG, PNG, or WebP photo from this device
                  </div>
                </div>
              </button>

              <button
                type="button"
                disabled={isProcessing}
                onClick={() => {
                  setErrorMessage(null);
                  setCameraError(null);
                  setMode('camera');
                }}
                className="w-full flex items-center gap-3.5 p-3.5 rounded-xl bg-[#5C6AE0] hover:bg-[#6A77E8] border border-[#6E7AE8]/40 text-left text-white transition-colors cursor-pointer disabled:opacity-60"
              >
                <div className="w-10 h-10 rounded-lg bg-white/15 text-white flex items-center justify-center shrink-0">
                  <Camera className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Take Live Photo</div>
                  <div className="text-xs text-white/80">
                    Open your camera and capture a photo right now
                  </div>
                </div>
              </button>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 dark:text-[#C6CEE0] bg-slate-100 dark:bg-[#141C2E] hover:bg-slate-200 dark:hover:bg-[#1B253B] border border-slate-200 dark:border-[#283450] transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-4">
            <div className="relative aspect-square w-full max-w-xs mx-auto rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-[#1D263B] flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                onLoadedMetadata={() => setIsVideoReady(true)}
                onPlaying={() => setIsVideoReady(true)}
                className={`w-full h-full object-cover ${
                  facingMode === 'user' ? '-scale-x-100' : ''
                } ${cameraError ? 'hidden' : 'block'}`}
              />

              {isCameraLoading && !cameraError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-200 bg-slate-950/75">
                  <Loader2 className="w-6 h-6 animate-spin text-[#8B97EE]" />
                  <span className="text-xs font-medium">Starting camera...</span>
                </div>
              )}

              {cameraError && (
                <div className="p-5 text-center space-y-3 text-slate-100">
                  <div className="w-11 h-11 rounded-full bg-rose-500/20 text-rose-300 flex items-center justify-center mx-auto">
                    <AlertCircle className="w-5 h-5" />
                  </div>
                  <p className="text-xs leading-relaxed text-slate-200" role="alert">
                    {cameraError}
                  </p>
                </div>
              )}
            </div>

            {cameraError ? (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => deviceCaptureInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#5C6AE0] hover:bg-[#6A77E8] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Open Device Camera</span>
                </button>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#141C2E] hover:bg-slate-200 dark:hover:bg-[#1B253B] text-slate-800 dark:text-[#C6CEE0] border border-slate-200 dark:border-[#283450] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Upload from Gallery</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void startCamera(facingMode)}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#141C2E] hover:bg-slate-200 dark:hover:bg-[#1B253B] text-slate-800 dark:text-[#C6CEE0] border border-slate-200 dark:border-[#283450] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Try Again</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'))
                  }
                  disabled={isCameraLoading || isProcessing}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-[#141C2E] hover:bg-slate-200 dark:hover:bg-[#1B253B] text-slate-800 dark:text-[#C6CEE0] border border-slate-200 dark:border-[#283450] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Switch Camera</span>
                </button>

                <button
                  type="button"
                  onClick={handleCaptureLivePhoto}
                  disabled={!isVideoReady || isCameraLoading || isProcessing}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#5C6AE0] hover:bg-[#6A77E8] text-white text-xs font-semibold border border-[#6E7AE8]/40 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isProcessing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Camera className="w-4 h-4" />
                  )}
                  <span>Capture Photo</span>
                </button>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-[#8E99B2] hover:text-slate-900 dark:hover:text-[#F1F4FA] transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
