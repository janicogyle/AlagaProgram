'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { analyzeImageQualityPixels, getImageQualityIssue } from '@/lib/imageQuality.mjs';
import styles from './FileUpload.module.css';

// Sample the preview for advice only. The original File is used for OCR and upload.
function getIdPhotoAdvice(image) {
  const { naturalWidth, naturalHeight } = image;
  const longEdge = Math.max(naturalWidth, naturalHeight);
  if (Math.min(naturalWidth, naturalHeight) < 400 || longEdge < 640) {
    return 'This image is small. Try a higher resolution photo so the letters are clear.';
  }

  try {
    // Mirror the ID settings in fileToIdentityImage without adding a client-side gate.
    const scale = Math.min(1, 600 / longEdge);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, Math.round(naturalWidth * scale));
    canvas.height = Math.max(2, Math.round(naturalHeight * scale));
    const { width, height } = canvas;
    const context = canvas.getContext('2d');
    if (!context) return '';
    context.drawImage(image, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    const metrics = analyzeImageQualityPixels({ data, width, height, step: 2 });
    const issue = getImageQualityIssue(metrics, {
      label: 'This photo', minSharpness: 35, minBrightness: 50, minContrast: 16,
    });
    // Use only the diagnosis. The shared helper also gives selfie-specific advice.
    return issue ? `${issue.split('. ')[0]}. Hold the phone steady in even light and avoid glare.` : '';
  } catch {
    return ''; // A browser may restrict canvas reads. Review and verification still work.
  }
}

function RegistrationIdPreview({ file, side }) {
  const imageRef = useRef(null);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    const image = imageRef.current;
    const url = URL.createObjectURL(file);
    image.onload = () => setFeedback({ file, message: getIdPhotoAdvice(image) });
    image.onerror = () => setFeedback({ file, message: 'Cannot preview this image. Choose a JPG or PNG photo.' });
    image.src = url;
    return () => {
      image.onload = null;
      image.onerror = null;
      image.removeAttribute('src');
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const advice = feedback?.file === file && feedback.message;
  return (
    <div className={styles.idReview}>
      <img ref={imageRef} alt={`Selected ${side} of ID`} />
      <p role="status" className={advice ? styles.sizeWarning : styles.idTip}>
        {advice || 'Check that all four corners are visible and you can read the text upright.'}
      </p>
    </div>
  );
}

const documentTypes = {
  prescription: { label: 'Prescription', accept: '.pdf,.jpg,.jpeg,.png' },
  officialReceipt: { label: 'Official Receipt', accept: '.pdf,.jpg,.jpeg,.png' },
  validId: { label: 'Valid ID', accept: '.pdf,.jpg,.jpeg,.png' },
  validIdImage: { label: 'Valid ID Image', accept: '.jpg,.jpeg,.png,image/jpeg,image/png' },
  selfie: { label: 'Selfie', accept: '.jpg,.jpeg,.png,image/jpeg,image/png' },
  confinementCert: { label: 'Certificate of Confinement', accept: '.pdf,.jpg,.jpeg,.png' },
  deathCert: { label: 'Death Certificate', accept: '.pdf,.jpg,.jpeg,.png' },
  other: { label: 'Other Documents', accept: '.pdf,.jpg,.jpeg,.png,.doc,.docx' },
};

export default function FileUpload({ 
  files = [], 
  onChange, 
  documentType = 'other',
  multiple = true,
  label,
  required = false,
  capture,
  registrationIdSide,
  idCameraRef,
  verificationBusy = false,
  actionText = 'Drag and drop files here, or',
}) {
  const [isDragging, setIsDragging] = useState(false);
  const [sizeErrors, setSizeErrors] = useState({});
  const inputRef = useRef(null);
  const videoRef = useRef(null);
  const cameraSession = useRef(null);
  const idGroupRef = useRef(null);
  const focusCameraPanel = useCallback((panel) => panel?.focus(), []);
  const [camera, setCamera] = useState(null);
  const [frameRatio, setFrameRatio] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const docConfig = documentTypes[documentType] || documentTypes.other;
  const MAX_FILE_SIZE = 5 * 1024 * 1024;
  const isSignupId = documentType === 'validIdImage' && !multiple && capture === 'environment'
    && (registrationIdSide === 'front' || registrationIdSide === 'back');
  const locked = isSignupId && verificationBusy;
  const reviewing = isSignupId && files.length > 0;
  const showingIdCamera = isSignupId && !!camera;

  const handleDragOver = (e) => {
    e.preventDefault();
    if (!locked) setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const droppedFiles = Array.from(e.dataTransfer.files);
    handleFiles(droppedFiles);
  };

  const handleFileSelect = (e) => {
    const selectedFiles = Array.from(e.target.files);
    if (isSignupId) e.target.value = '';
    handleFiles(selectedFiles);
  };

  const handleFiles = (newFiles) => {
    if (locked) return;
    const errors = {};
    const validFiles = [];
    
    for (const file of newFiles) {
      if (file.size > MAX_FILE_SIZE) {
        errors[file.name] = `File exceeds 5MB limit (${formatFileSize(file.size)})`;
      } else {
        validFiles.push(file);
      }
    }
    
    setSizeErrors(errors);
    
    if (validFiles.length > 0) {
      if (isSignupId) {
        idCameraRef?.current?.stop();
        setCameraError('');
      }
      if (multiple) {
        onChange([...files, ...validFiles]);
      } else {
        onChange(validFiles.slice(0, 1));
      }
    }
  };
  const stopCamera = useCallback(() => {
    const session = cameraSession.current;
    if (!session) return;
    cameraSession.current = null;
    if (idCameraRef?.current === session) {
      idCameraRef.current = null;
      const group = idGroupRef.current;
      if (group?.contains(document.activeElement)) group.focus({ preventScroll: true });
    }
    session.stream?.getTracks().forEach((track) => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    setCamera(null);
    setFrameRatio(0);
    setCapturing(false);
  }, [idCameraRef]);

  useEffect(() => stopCamera, [stopCamera]);

  useEffect(() => {
    const video = videoRef.current;
    if (!camera?.stream || !video) return;
    video.srcObject = camera.stream;
    video.play().catch(() => {
      if (cameraSession.current?.stream !== camera.stream) return;
      stopCamera();
      setCameraError('The camera preview could not start. Try again or upload an image.');
    });
  }, [camera, stopCamera]);

  const openCamera = async () => {
    if (locked) return;
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not supported by this browser. Use Upload image instead.');
      return;
    }

    // Only one signup side can own the camera, including a pending permission request.
    idCameraRef?.current?.stop();
    stopCamera();
    const session = { stop: stopCamera };
    cameraSession.current = session;
    if (idCameraRef) idCameraRef.current = session;
    setCamera({ stream: null });

    const video = { facingMode: capture === 'user' ? 'user' : { ideal: 'environment' } };
    const preferred = isSignupId ? { ...video, width: { ideal: 1920 }, height: { ideal: 1080 } } : video;
    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: preferred, audio: false });
      } catch (error) {
        if (cameraSession.current !== session) return;
        if (!isSignupId || !['OverconstrainedError', 'ConstraintNotSatisfiedError', 'TypeError'].includes(error.name)) {
          throw error;
        }
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      }
      if (cameraSession.current !== session) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      session.stream = stream;
      setCamera({ stream });
    } catch {
      if (cameraSession.current !== session) return;
      stopCamera();
      setCameraError('Camera access was unavailable or denied. Allow camera access or use Upload image.');
    }
  };

  const updateFrameRatio = ({ currentTarget: video }) => {
    if (video.videoWidth && video.videoHeight) setFrameRatio(video.videoWidth / video.videoHeight);
  };

  const capturePhoto = () => {
    const session = cameraSession.current;
    if (locked || !session || session.saving) return;
    const video = videoRef.current;
    if (!video?.videoWidth || !video?.videoHeight || video.readyState < 2) {
      setCameraError('The camera is still starting. Please wait a moment and try again.');
      return;
    }

    session.saving = true;
    setCapturing(true);
    setCameraError('');
    const failed = () => {
      stopCamera();
      setCameraError('The photo could not be captured. Please try again.');
    };
    try {
      // Draw only the source video. The positioning guide is a separate screen overlay.
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (cameraSession.current !== session) return;
        if (!blob) {
          failed();
          return;
        }
        const file = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' });
        stopCamera();
        handleFiles([file]);
      }, 'image/jpeg', 0.9);
    } catch {
      failed();
    }
  };

  const removeFile = (index) => {
    if (locked) return;
    if (isSignupId) {
      idCameraRef?.current?.stop();
      setSizeErrors({});
      setCameraError('');
    }
    const newFiles = files.filter((_, i) => i !== index);
    onChange(newFiles);
  };

  const getFileIcon = (file) => {
    const extension = file.name.split('.').pop().toLowerCase();
    if (['jpg', 'jpeg', 'png', 'gif'].includes(extension)) {
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <polyline points="21 15 16 10 5 21" />
        </svg>
      );
    }
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
      </svg>
    );
  };

  const formatFileSize = (bytes) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  const getFilePreview = (file) => {
    const extension = file.name.split('.').pop().toLowerCase();
    if (['jpg', 'jpeg', 'png', 'gif'].includes(extension)) {
      return URL.createObjectURL(file);
    }
    return null;
  };

  return (
    <div
      className={isSignupId ? `${styles.fileUploadContainer} ${styles.signupId}` : styles.fileUploadContainer}
      ref={isSignupId ? idGroupRef : undefined}
      tabIndex={isSignupId ? -1 : undefined}
      role={isSignupId ? 'group' : undefined}
      aria-label={isSignupId ? label : undefined}
    >
      {label && (
        <label className={styles.label}>
          {label}
          {required && <span className={styles.required}>*</span>}
        </label>
      )}
      
      {Object.keys(sizeErrors).length > 0 && (
        <div className={styles.sizeWarning} role={isSignupId ? 'alert' : undefined}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="none">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
          </svg>
          <div className={styles.sizeWarningText}>
            {Object.entries(sizeErrors).map(([name, error]) => (
              <div key={name}>{error}</div>
            ))}
          </div>
        </div>
      )}
      
      <div
        hidden={showingIdCamera}
        className={`${reviewing ? styles.idDrop : styles.dropZone} ${isDragging ? styles.dragging : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={reviewing || locked ? undefined : () => inputRef.current?.click()}
      >
        <input
          ref={inputRef}
          type="file"
          disabled={locked}
          aria-label={isSignupId ? label : undefined}
          multiple={multiple}
          onChange={handleFileSelect}
          accept={docConfig.accept}
          className={styles.hiddenInput}
        />
        {reviewing && (
          <>
            <RegistrationIdPreview file={files[0]} side={registrationIdSide} />
            <span className={styles.fileSize}>{files[0].name} · {formatFileSize(files[0].size)}</span>
          </>
        )}
        <div className={styles.dropZoneContent}>
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
          <p className={styles.dropText}>
            <span>{actionText} </span>
            <span className={styles.browseLink}>browse</span>
          </p>
          <p className={styles.hint}>
            {documentType === 'validIdImage' || documentType === 'selfie'
              ? 'Supported: JPG, PNG · Max 5MB'
              : 'Supported: PDF, JPG, PNG · Max 5MB'}
          </p>
          <p className={styles.hint}>Please upload files up to 5MB only.</p>
        </div>
      </div>

      {capture && !showingIdCamera && (
        <div className={styles.sourceActions}>
          <button
            type="button"
            className={styles.sourceButton}
            disabled={locked}
            onClick={() => inputRef.current?.click()}
          >
            {isSignupId ? `${reviewing ? 'Replace' : 'Upload'} ${registrationIdSide} image` : 'Upload image'}
          </button>
          <button type="button" className={styles.sourceButtonPrimary} disabled={locked} onClick={openCamera}>
            {isSignupId ? `${reviewing ? 'Retake' : 'Take'} ${registrationIdSide} photo` : 'Take photo'}
          </button>
          {reviewing && (
            <button type="button" className={styles.sourceButton} disabled={locked} onClick={() => removeFile(0)}>
              Remove {registrationIdSide} image
            </button>
          )}
        </div>
      )}

      {cameraError && <p className={styles.cameraError} role="alert">{cameraError}</p>}

      {capture && camera && (
        <div
          className={styles.cameraPanel}
          ref={isSignupId ? focusCameraPanel : undefined}
          tabIndex={isSignupId ? -1 : undefined}
          role={isSignupId ? 'group' : undefined}
          aria-label={isSignupId ? `Camera for ${registrationIdSide} of ID` : undefined}
        >
          {isSignupId ? (
            <>
              <p className={styles.cameraTip} role="status">
                {frameRatio
                  ? `Keep the whole ${registrationIdSide} of the ID inside the corners. Hold steady and avoid glare.`
                  : 'Opening camera…'}
              </p>
              <div
                className={styles.idFrame}
                style={frameRatio ? { '--frame-ratio': frameRatio } : undefined}
              >
                <video
                  ref={videoRef}
                  className={styles.cameraVideo}
                  aria-label={`Live preview of the ${registrationIdSide} of the ID`}
                  onLoadedMetadata={updateFrameRatio}
                  onResize={updateFrameRatio}
                  autoPlay playsInline muted
                />
                {frameRatio > 0 && (
                  <svg className={styles.idGuide} viewBox="0 0 160 100" aria-hidden="true" focusable="false">
                    <path d="M22 2H2V22 M138 2H158V22 M2 78V98H22 M138 98H158V78" />
                  </svg>
                )}
              </div>
            </>
          ) : (
            <video ref={videoRef} className={styles.cameraVideo} autoPlay playsInline muted />
          )}
          <div className={styles.cameraControls}>
            <button
              type="button"
              className={styles.sourceButtonPrimary}
              disabled={locked || capturing || (isSignupId && !frameRatio)}
              onClick={capturePhoto}
            >
              {isSignupId ? `Capture ${registrationIdSide} photo` : 'Capture photo'}
            </button>
            <button type="button" className={styles.sourceButton} onClick={stopCamera}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {!isSignupId && files.length > 0 && (
        <div className={styles.fileList}>
          {files.map((file, index) => {
            const preview = getFilePreview(file);
            return (
              <div key={index} className={styles.fileItem}>
                <div className={styles.filePreview}>
                  {preview ? (
                    <img src={preview} alt={file.name} className={styles.previewImage} />
                  ) : (
                    <div className={styles.fileIconWrapper}>
                      {getFileIcon(file)}
                    </div>
                  )}
                </div>
                <div className={styles.fileDetails}>
                  <span className={styles.fileName}>{file.name}</span>
                  <span className={styles.fileSize}>{formatFileSize(file.size)}</span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeFile(index);
                  }}
                  className={styles.removeBtn}
                  aria-label="Remove file"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
