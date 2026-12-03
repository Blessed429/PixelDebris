import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import L from 'leaflet';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Cpu,
  ImagePlus,
  LocateFixed,
  MapPin,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  SwitchCamera,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatHarareTime,
  STANDARD_WASTE_CATEGORIES,
  ZIMBABWE_SUBURB_PRESETS,
} from '../data/pixeldebrisKnowledge';
import { apiFetch, readApiJson } from '../lib/apiClient';
import {
  compressImageToDataUrl,
  extractExifLocation,
  uploadCompressedImage,
  type ProcessedPhotoUpload,
} from '../lib/imageUtils';
import type {
  AiPrediction,
  LanguageCode,
  ReportPriority,
  ReportSeverity,
  ReportType,
  WasteCategory,
} from '../types/pixeldebris';

interface ReportWasteWizardProps {
  language: LanguageCode;
  initialCaptureMode?: 'camera' | 'gallery' | null;
  onSubmitted: (reportId: string, referenceCode: string) => void;
  onCancel: () => void;
}

const REPORT_TYPES: ReportType[] = [
  'Illegal dumping',
  'Overflowing bins',
  'Uncollected household waste',
  'Roadside waste',
  'Electronic waste',
  'Environmental pollution',
  'Other waste-related problems',
];

const PRIORITIES: ReportPriority[] = ['Low', 'Medium', 'High', 'Urgent'];
const SEVERITIES: ReportSeverity[] = ['Low', 'Medium', 'High', 'Critical'];

function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function ReportWasteWizard({
  language,
  initialCaptureMode = null,
  onSubmitted,
  onCancel,
}: ReportWasteWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [idempotencyKey] = useState(() => `idem-${crypto.randomUUID()}`);

  // Step 1: Photos & Camera
  const [photos, setPhotos] = useState<ProcessedPhotoUpload[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraPermissionState, setCameraPermissionState] = useState<
    'prompt' | 'granted' | 'denied' | 'unsupported'
  >('prompt');
  const [availableVideoDevices, setAvailableVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceIndex, setActiveDeviceIndex] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  // Step 2: AI Waste Identification
  const [aiLoading, setAiLoading] = useState(false);
  const [aiPrediction, setAiPrediction] = useState<AiPrediction | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  // Step 3: 3-Tier Location State
  const [photoLat, setPhotoLat] = useState<number | null>(null);
  const [photoLng, setPhotoLng] = useState<number | null>(null);
  const [photoCapturedAt, setPhotoCapturedAt] = useState<string | null>(null);
  const [photoLocationSource, setPhotoLocationSource] = useState<string>(
    'Original photograph location unavailable',
  );

  const [submissionLat, setSubmissionLat] = useState<number | null>(null);
  const [submissionLng, setSubmissionLng] = useState<number | null>(null);
  const [submissionAccuracyM, setSubmissionAccuracyM] = useState<number | null>(null);
  const [gpsStatusMsg, setGpsStatusMsg] = useState<string>(
    'Click "Detect My GPS" to record your device location, or select the waste location directly on the map.',
  );
  const [gpsLoading, setGpsLoading] = useState(false);

  // Confirmed Waste Location (defaults centred on Zimbabwe / Harare)
  const [confirmedLat, setConfirmedLat] = useState<number>(-17.8321);
  const [confirmedLng, setConfirmedLng] = useState<number>(31.0419);
  const [confirmedAddress, setConfirmedAddress] = useState<string>('Harare CBD, Zimbabwe');
  const [city, setCity] = useState<string>('Harare');
  const [suburb, setSuburb] = useState<string>('Harare CBD');
  const [ward, setWard] = useState<string>('Ward 6');
  const [locationConfirmed, setLocationConfirmed] = useState<boolean>(false);

  const [addressQuery, setAddressQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    { name: string; city: string; ward: string; lat: number; lng: number }[]
  >([]);
  const [searchingAddress, setSearchingAddress] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Leaflet map refs for Step 3
  const stepMapRef = useRef<HTMLDivElement | null>(null);
  const leafletMapRef = useRef<L.Map | null>(null);
  const leafletLayerRef = useRef<L.LayerGroup | null>(null);

  // Step 4: Details
  const [title, setTitle] = useState('');
  const [wasteCategory, setWasteCategory] = useState<WasteCategory>('Mixed waste');
  const [reportType, setReportType] = useState<ReportType>('Illegal dumping');
  const [description, setDescription] = useState('');
  const [quantityEstimate, setQuantityEstimate] = useState('Medium pile (100–250 kg)');
  const [estimatedWeightKg, setEstimatedWeightKg] = useState<number>(150);
  const [severity, setSeverity] = useState<ReportSeverity>('Medium');
  const [priority, setPriority] = useState<ReportPriority>('Medium');
  const [landmarks, setLandmarks] = useState('');
  const [comments, setComments] = useState('');
  const [step4Error, setStep4Error] = useState<string | null>(null);

  // Step 5: Submission
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Stop camera stream safely
  const stopCameraStream = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOpen(false);
  };

  useEffect(() => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraPermissionState('unsupported');
      return;
    }
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'camera' as PermissionName })
        .then((status) => {
          setCameraPermissionState(status.state as 'prompt' | 'granted' | 'denied');
          status.onchange = () => {
            setCameraPermissionState(status.state as 'prompt' | 'granted' | 'denied');
          };
        })
        .catch(() => {
          // Permissions API query for 'camera' not supported in all browsers; keep 'prompt'
        });
    }
  }, []);

  // Attach active MediaStream reliably after the <video> element mounts
  useEffect(() => {
    if (cameraOpen && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [cameraOpen]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
      }
    };
  }, []);

  useEffect(() => {
    if (initialCaptureMode === 'camera') {
      void startCamera('environment');
    } else if (initialCaptureMode === 'gallery') {
      setTimeout(() => galleryInputRef.current?.click(), 150);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCaptureMode]);

  const startCamera = async (
    requestedFacing: 'environment' | 'user' = facingMode,
    requestedDeviceId?: string,
  ) => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraPermissionState('unsupported');
      setCameraError(
        'Camera capture is not supported in this browser or context. Please use Upload from Gallery.',
      );
      return;
    }

    stopCameraStream();
    try {
      const videoConstraints: MediaTrackConstraints = requestedDeviceId
        ? { deviceId: { exact: requestedDeviceId } }
        : { facingMode: { ideal: requestedFacing } };

      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraints,
        audio: false,
      });
      streamRef.current = stream;
      setFacingMode(requestedFacing);
      setCameraPermissionState('granted');
      setCameraOpen(true);

      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      setAvailableVideoDevices(devices.filter((d) => d.kind === 'videoinput'));

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => {});
      }
    } catch (err: unknown) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraPermissionState('denied');
        setCameraError(
          'Camera permission was denied. Please allow camera access in your browser site settings and click Retry Camera Permission, or upload photographs from your device gallery.',
        );
      } else {
        setCameraError(
          'No accessible camera device was detected. Please upload photographs from your gallery instead.',
        );
      }
    }
  };

  const handleSwitchCamera = () => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    if (availableVideoDevices.length > 1) {
      const nextIdx = (activeDeviceIndex + 1) % availableVideoDevices.length;
      setActiveDeviceIndex(nextIdx);
      void startCamera(nextFacing, availableVideoDevices[nextIdx].deviceId);
    } else {
      void startCamera(nextFacing);
    }
  };

  const handleCapturePhoto = async () => {
    if (!videoRef.current) return;
    setUploading(true);
    setUploadProgressText('Compressing and stripping sensitive metadata...');
    setCameraError(null);
    try {
      const { dataUrl, mimeType } = await compressImageToDataUrl(videoRef.current);

      // Request GPS coordinates near time of capture when camera is active
      let capLat: number | null = null;
      let capLng: number | null = null;
      let capSource = 'Original photograph location unavailable';
      const capTime = new Date().toISOString();

      if (navigator.geolocation) {
        setUploadProgressText('Requesting capture GPS coordinates...');
        await new Promise<void>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              capLat = Number(pos.coords.latitude.toFixed(6));
              capLng = Number(pos.coords.longitude.toFixed(6));
              capSource = 'Camera Capture GPS';
              setSubmissionLat(capLat);
              setSubmissionLng(capLng);
              setSubmissionAccuracyM(Math.round(pos.coords.accuracy));
              resolve();
            },
            () => resolve(),
            { enableHighAccuracy: true, timeout: 4000 },
          );
        });
      }

      setUploadProgressText('Uploading compressed image to secure server...');
      const uploaded = await uploadCompressedImage(dataUrl);
      const item: ProcessedPhotoUpload = {
        id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        storageUri: uploaded.storageUri,
        previewDataUrl: dataUrl,
        mimeType,
        fileSizeBytes: uploaded.fileSizeBytes,
        photoLat: capLat,
        photoLng: capLng,
        photoCapturedAt: capTime,
        photoLocationSource: capSource,
      };

      setPhotos((prev) => [...prev, item]);
      if (capLat !== null && capLng !== null && photoLat === null) {
        setPhotoLat(capLat);
        setPhotoLng(capLng);
        setPhotoCapturedAt(capTime);
        setPhotoLocationSource(capSource);
        setConfirmedLat(capLat);
        setConfirmedLng(capLng);
        void reverseGeocodeAndPopulate(capLat, capLng);
      }

      stopCameraStream();
    } catch (err: unknown) {
      setCameraError(err instanceof Error ? err.message : 'Failed to capture photograph.');
    } finally {
      setUploading(false);
      setUploadProgressText('');
    }
  };

  const handleGalleryUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    setUploading(true);
    setCameraError(null);

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const lowerName = file.name.toLowerCase();
        const hasValidExt = /\.(jpe?g|png|webp)$/i.test(lowerName);
        const hasValidMime = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
        if (!hasValidMime && !(file.type === '' && hasValidExt)) {
          throw new Error(`Unsupported file format (${file.name}). Only JPEG, PNG, and WebP are accepted.`);
        }

        setUploadProgressText(`Extracting EXIF metadata (${i + 1}/${files.length})...`);
        const exifLoc = await extractExifLocation(file);

        setUploadProgressText(`Compressing image (${i + 1}/${files.length})...`);
        const { dataUrl, mimeType } = await compressImageToDataUrl(file);

        setUploadProgressText(`Uploading photograph (${i + 1}/${files.length})...`);
        const uploaded = await uploadCompressedImage(dataUrl);

        const item: ProcessedPhotoUpload = {
          id: `ph-${Date.now()}-${i}`,
          storageUri: uploaded.storageUri,
          previewDataUrl: dataUrl,
          mimeType,
          fileSizeBytes: uploaded.fileSizeBytes,
          photoLat: exifLoc.lat,
          photoLng: exifLoc.lng,
          photoCapturedAt: exifLoc.capturedAt,
          photoLocationSource: exifLoc.source,
        };

        setPhotos((prev) => [...prev, item]);

        if (exifLoc.lat !== null && exifLoc.lng !== null && photoLat === null) {
          setPhotoLat(exifLoc.lat);
          setPhotoLng(exifLoc.lng);
          setPhotoCapturedAt(exifLoc.capturedAt);
          setPhotoLocationSource(exifLoc.source);
          setConfirmedLat(exifLoc.lat);
          setConfirmedLng(exifLoc.lng);
          void reverseGeocodeAndPopulate(exifLoc.lat, exifLoc.lng);
        }
      }
    } catch (err: unknown) {
      setCameraError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      setUploadProgressText('');
      if (galleryInputRef.current) galleryInputRef.current.value = '';
    }
  };

  const removePhoto = (id: string) => {
    setPhotos((prev) => prev.filter((p) => p.id !== id));
  };

  // Step 2: AI Classification
  const runAiIdentification = async () => {
    if (photos.length === 0) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await apiFetch('/api/ai/classify-waste', {
        method: 'POST',
        body: JSON.stringify({
          imageDataUrl: photos[0].previewDataUrl,
          note: description,
          locationName: `${suburb}, ${city}`,
        }),
      });
      const data = await readApiJson<{ error?: string; prediction?: AiPrediction }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'AI classification unavailable.');
      }
      const pred = data.prediction as AiPrediction;
      setAiPrediction(pred);
      setWasteCategory(pred.wasteCategory);
      setReportType(pred.reportType);
      setSeverity(pred.severity);
      setEstimatedWeightKg(pred.estimatedWeightKg);
      if (pred.isHazardous || pred.severity === 'Critical') {
        setPriority('Urgent');
      } else if (pred.severity === 'High') {
        setPriority('High');
      }
      if (!title.trim()) {
        setTitle(`${pred.wasteCategory} — ${pred.reportType}`);
      }
      if (!description.trim()) {
        setDescription(pred.summaryEn);
      }
    } catch (err: unknown) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'AI classification is currently unavailable. Please select the waste category manually.',
      );
    } finally {
      setAiLoading(false);
    }
  };

  // Step 3: Reverse Geocoding & GPS
  const reverseGeocodeAndPopulate = async (lat: number, lng: number) => {
    try {
      const res = await apiFetch(`/api/geocode/reverse?lat=${lat}&lng=${lng}`);
      if (res.ok) {
        const data = await readApiJson<{ address?: string; suburb?: string; city?: string }>(res);
        if (data.address) setConfirmedAddress(data.address);
        if (data.suburb) setSuburb(data.suburb);
        if (data.city) setCity(data.city);
      }
    } catch {
      setConfirmedAddress(`${lat.toFixed(5)}, ${lng.toFixed(5)}`);
    }
  };

  const detectCurrentDeviceGps = () => {
    if (!navigator.geolocation) {
      setGpsStatusMsg(
        'Geolocation is not supported by your browser. Please select or search the waste location on the map.',
      );
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const acc = Math.round(pos.coords.accuracy);
        setSubmissionLat(lat);
        setSubmissionLng(lng);
        setSubmissionAccuracyM(acc);
        setGpsStatusMsg(`Device GPS detected (±${acc}m accuracy).`);

        // If no photo GPS was present, propose device GPS as starting point on map
        if (photoLat === null) {
          setConfirmedLat(lat);
          setConfirmedLng(lng);
          void reverseGeocodeAndPopulate(lat, lng);
        }
        setGpsLoading(false);
      },
      (err) => {
        setGpsStatusMsg(
          `Location permission declined or unavailable (${err.message}). You can manually click the map or search a suburb/address below.`,
        );
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const handleSearchAddress = async () => {
    setSearchingAddress(true);
    setSearchError(null);
    try {
      const res = await apiFetch(`/api/geocode/search?q=${encodeURIComponent(addressQuery)}`);
      const data = await readApiJson<{
        error?: string;
        results?: { name: string; city: string; ward: string; lat: number; lng: number }[];
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Location search failed.');
      }
      setSearchResults(data.results ?? []);
    } catch (err: unknown) {
      setSearchError(err instanceof Error ? err.message : 'Unable to search Zimbabwe locations.');
    } finally {
      setSearchingAddress(false);
    }
  };

  // Initialize / Sync Step 3 Leaflet Map
  useEffect(() => {
    if (step !== 3 || !stepMapRef.current) return;

    if (!leafletMapRef.current) {
      const map = L.map(stepMapRef.current, {
        center: [confirmedLat, confirmedLng],
        zoom: 13,
      });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      map.on('click', (e: L.LeafletMouseEvent) => {
        const lat = Number(e.latlng.lat.toFixed(6));
        const lng = Number(e.latlng.lng.toFixed(6));
        setConfirmedLat(lat);
        setConfirmedLng(lng);
        setLocationConfirmed(false);
        void reverseGeocodeAndPopulate(lat, lng);
      });

      leafletMapRef.current = map;
      leafletLayerRef.current = L.layerGroup().addTo(map);
      window.setTimeout(() => map.invalidateSize(), 80);
    }

    const map = leafletMapRef.current;
    const layer = leafletLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    // 1. Photo capture location marker (Blue)
    if (photoLat !== null && photoLng !== null) {
      const photoIcon = L.divIcon({
        className: 'pd-pin',
        html: `<div style="width:16px;height:16px;border-radius:9999px;background:#2563eb;border:2.5px solid #fff;box-shadow:0 2px 5px rgba(0,0,0,0.3);"></div>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });
      L.marker([photoLat, photoLng], { icon: photoIcon })
        .bindTooltip(`Photograph Location (${photoLocationSource})`)
        .addTo(layer);
    }

    // 2. Device submission location marker (Amber)
    if (submissionLat !== null && submissionLng !== null) {
      const subIcon = L.divIcon({
        className: 'pd-pin',
        html: `<div style="width:16px;height:16px;border-radius:9999px;background:#d97706;border:2.5px solid #fff;box-shadow:0 2px 5px rgba(0,0,0,0.3);"></div>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });
      L.marker([submissionLat, submissionLng], { icon: subIcon })
        .bindTooltip('Device Submission Location')
        .addTo(layer);
    }

    // 3. Confirmed waste location draggable marker (Emerald Green)
    const confirmedIcon = L.divIcon({
      className: 'pd-pin',
      html: `<div style="width:24px;height:24px;border-radius:9999px;background:#047857;border:3px solid #fff;box-shadow:0 3px 8px rgba(0,0,0,0.35);"></div>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });
    const confirmedMarker = L.marker([confirmedLat, confirmedLng], {
      icon: confirmedIcon,
      draggable: true,
    })
      .bindTooltip('Confirmed Waste Location (Drag or click map to adjust)', { permanent: false })
      .addTo(layer);

    confirmedMarker.on('dragend', () => {
      const pos = confirmedMarker.getLatLng();
      const lat = Number(pos.lat.toFixed(6));
      const lng = Number(pos.lng.toFixed(6));
      setConfirmedLat(lat);
      setConfirmedLng(lng);
      setLocationConfirmed(false);
      void reverseGeocodeAndPopulate(lat, lng);
    });

    map.panTo([confirmedLat, confirmedLng]);
  }, [step, confirmedLat, confirmedLng, photoLat, photoLng, submissionLat, submissionLng, photoLocationSource]);

  // Cleanup map when leaving step 3 or unmounting wizard
  useEffect(() => {
    if (step !== 3 && leafletMapRef.current) {
      leafletMapRef.current.remove();
      leafletMapRef.current = null;
      leafletLayerRef.current = null;
    }
  }, [step]);

  useEffect(() => {
    return () => {
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
        leafletLayerRef.current = null;
      }
    };
  }, []);

  const locationMismatchKm = useMemo(() => {
    if (photoLat !== null && photoLng !== null && submissionLat !== null && submissionLng !== null) {
      return haversineDistanceKm(photoLat, photoLng, submissionLat, submissionLng);
    }
    if (photoLat !== null && photoLng !== null) {
      return haversineDistanceKm(photoLat, photoLng, confirmedLat, confirmedLng);
    }
    return 0;
  }, [photoLat, photoLng, submissionLat, submissionLng, confirmedLat, confirmedLng]);

  const handleFinalSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey,
          title: title.trim() || `${wasteCategory} — ${reportType} in ${suburb}`,
          description: description.trim() || 'Waste report submitted via PixelDebris.',
          reportType,
          wasteCategory,
          quantityEstimate,
          estimatedWeightKg,
          severity,
          priority,
          city,
          suburb,
          ward,
          landmarks,
          comments,
          photoLat,
          photoLng,
          photoCapturedAt,
          photoLocationSource,
          submissionLat,
          submissionLng,
          submissionAccuracyM,
          confirmedLat,
          confirmedLng,
          confirmedAddress,
          images: photos,
          aiPrediction,
        }),
      });
      const data = await readApiJson<{
        error?: string;
        reportId?: string;
        referenceCode?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit waste report.');
      }
      onSubmitted(data.reportId ?? '', data.referenceCode ?? '');
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : 'Report submission failed.');
      setSubmitting(false);
    }
  };

  const steps = [
    { num: 1, label: 'Photos' },
    { num: 2, label: 'AI Analysis' },
    { num: 3, label: 'GPS & Map' },
    { num: 4, label: 'Details' },
    { num: 5, label: 'Review' },
  ] as const;

  return (
    <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      {/* Header & Step Progress Indicator */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">Guided Waste Reporting Wizard</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Step {step} of 5 · All coordinates remain under your control prior to submission
          </p>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto">
          {steps.map((s) => (
            <button
              key={s.num}
              type="button"
              disabled={s.num > 1 && photos.length === 0}
              onClick={() => setStep(s.num)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                step === s.num
                  ? 'bg-emerald-800 text-white border-emerald-800'
                  : step > s.num
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
              }`}
            >
              {s.num}. {s.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              stopCameraStream();
              onCancel();
            }}
            className="ml-2 p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-white rounded-md"
            aria-label="Close reporting wizard"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="p-5 sm:p-6 space-y-6">
        {/* STEP 1: CAPTURE OR UPLOAD WASTE IMAGES */}
        {step === 1 && (
          <div className="space-y-5">
            {/* Explicit Camera Permission Explanation & Status */}
            <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5 max-w-2xl">
                <div className="font-semibold text-slate-900 dark:text-white">
                  Camera & Photo Evidence Access
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  {cameraPermissionState === 'granted'
                    ? 'Camera permission is granted. You can take live photographs or upload from your gallery.'
                    : cameraPermissionState === 'denied'
                      ? 'Camera permission is currently blocked in your browser. Allow camera access in site permissions and retry, or upload from your gallery.'
                      : cameraPermissionState === 'unsupported'
                        ? 'Live camera API is unavailable in this browser; please upload photographs from your gallery.'
                        : 'PixelDebris requests your camera only when you choose "Take a Photo" so you can capture live waste evidence.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void startCamera('environment')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-lg whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5" />
                {cameraPermissionState === 'denied'
                  ? 'Retry Camera Permission'
                  : cameraPermissionState === 'granted'
                    ? 'Open Camera'
                    : 'Allow & Open Camera'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => void startCamera('environment')}
                className="flex items-center justify-center gap-3 py-5 px-4 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-semibold text-sm transition-colors"
              >
                <Camera className="w-5 h-5" />
                Take a Photo (Device Camera)
              </button>

              <label className="flex items-center justify-center gap-3 py-5 px-4 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-700 dark:hover:border-emerald-500 cursor-pointer font-semibold text-sm transition-colors">
                <ImagePlus className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                Upload from Gallery (JPEG / PNG / WebP)
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  multiple
                  onChange={handleGalleryUpload}
                  className="sr-only"
                />
              </label>
            </div>

            {uploading && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-900 dark:text-emerald-200">
                {uploadProgressText || 'Processing image...'}
              </div>
            )}

            {cameraError && (
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 rounded-lg">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{cameraError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void startCamera(facingMode)}
                  className="px-3 py-1.5 font-semibold bg-amber-700 text-white rounded-md hover:bg-amber-800 shrink-0"
                >
                  Retry Camera Permission
                </button>
              </div>
            )}

            {cameraOpen && (
              <div className="bg-slate-950 rounded-xl overflow-hidden border border-slate-800">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full max-h-[420px] object-contain bg-black"
                />
                <div className="p-4 flex flex-wrap items-center justify-between gap-3 bg-slate-900">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSwitchCamera}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 text-white rounded-lg hover:bg-slate-700"
                    >
                      <SwitchCamera className="w-4 h-4" />
                      Switch Camera {availableVideoDevices.length > 1 ? `(${availableVideoDevices.length})` : ''}
                    </button>
                    <button
                      type="button"
                      onClick={stopCameraStream}
                      className="px-3 py-2 text-xs font-medium text-slate-300 hover:text-white"
                    >
                      Close Camera
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => void handleCapturePhoto()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg"
                  >
                    <Camera className="w-4 h-4" />
                    Capture Photograph
                  </button>
                </div>
              </div>
            )}

            {photos.length > 0 ? (
              <div className="space-y-3">
                <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Uploaded Evidence Photographs ({photos.length})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {photos.map((ph, idx) => (
                    <div
                      key={ph.id}
                      className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-900"
                    >
                      <img
                        src={ph.previewDataUrl}
                        alt={`Waste evidence ${idx + 1}`}
                        className="w-full h-40 object-cover"
                      />
                      <div className="p-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-mono text-slate-700 dark:text-slate-300 truncate">
                            {Math.round(ph.fileSizeBytes / 1024)} KB · {ph.photoLocationSource}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removePhoto(ph.id)}
                          className="p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950 rounded"
                          aria-label="Remove photograph"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Take a photograph or upload at least one waste image (JPEG, PNG, or WebP) to proceed.
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={photos.length === 0 || uploading}
                onClick={() => {
                  stopCameraStream();
                  setStep(2);
                  if (!aiPrediction) void runAiIdentification();
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-emerald-800 text-white rounded-lg hover:bg-emerald-900 disabled:opacity-50"
              >
                Continue to AI Analysis
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: AI WASTE IDENTIFICATION */}
        {step === 2 && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-5 space-y-3">
                {photos[0] && (
                  <img
                    src={photos[0].previewDataUrl}
                    alt="Primary uploaded waste photograph"
                    className="w-full h-56 object-cover rounded-xl border border-slate-200 dark:border-slate-700"
                  />
                )}
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => void runAiIdentification()}
                  className="w-full inline-flex items-center justify-center gap-2 py-2 px-4 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"
                >
                  <Cpu className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  {aiLoading ? 'Analysing Photograph...' : 'Re-run AI Classification'}
                </button>
              </div>

              <div className="lg:col-span-7 space-y-4">
                {aiLoading && (
                  <div className="p-4 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-600 dark:text-slate-300">
                    Inspecting photograph with PixelDebris Gemini Vision model...
                  </div>
                )}

                {aiError && (
                  <div className="p-4 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-900 dark:text-amber-200 space-y-1">
                    <div className="font-semibold">AI Service Unavailable — Manual Fallback Active</div>
                    <p>{aiError}</p>
                  </div>
                )}

                {aiPrediction && (
                  <div className="border border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/30 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-emerald-900 dark:text-emerald-300">
                        AI Suggestion: {aiPrediction.wasteCategory}
                      </span>
                      {aiPrediction.confidence !== null && (
                        <span className="font-mono tabular-nums text-emerald-800 dark:text-emerald-400">
                          {aiPrediction.confidence}% confidence
                        </span>
                      )}
                    </div>

                    {aiPrediction.isHazardous && (
                      <div className="flex items-start gap-2 p-3 bg-red-50 dark:bg-red-950/70 border border-red-300 dark:border-red-800 rounded-lg text-xs text-red-900 dark:text-red-200">
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                        <span>
                          <strong>Hazardous Waste Warning:</strong> Do not touch or approach this
                          material. Maintain a safe distance and submit this report immediately for
                          authorised municipal and EMA responders.
                        </span>
                      </div>
                    )}

                    <div className="text-xs space-y-1.5 text-slate-700 dark:text-slate-300">
                      <p>
                        <strong>Description:</strong>{' '}
                        {language === 'sn'
                          ? aiPrediction.summarySn
                          : language === 'nd'
                            ? aiPrediction.summaryNd
                            : aiPrediction.summaryEn}
                      </p>
                      <p>
                        <strong>Environmental Concerns:</strong> {aiPrediction.environmentalConcerns}
                      </p>
                      <p>
                        <strong>Handling Guidance:</strong> {aiPrediction.recommendedAction}
                      </p>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium mb-1.5">
                    Confirm or Manually Correct Waste Category
                  </label>
                  <select
                    value={wasteCategory}
                    onChange={(e) => setWasteCategory(e.target.value as WasteCategory)}
                    className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    {STANDARD_WASTE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-emerald-800 text-white rounded-lg hover:bg-emerald-900"
              >
                Continue to GPS & Map
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: CAPTURE AND CONFIRM 3-TIER GPS LOCATION */}
        {step === 3 && (
          <div className="space-y-5">
            {/* Location Permission Explanation & Controls */}
            <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 max-w-2xl">
                <div className="text-xs font-semibold">
                  Why PixelDebris Requests GPS Location
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {gpsStatusMsg} We separate photograph metadata, your device location, and the
                  confirmed waste pin so collection crews dispatch accurately even if you submit
                  later from another place.
                </p>
              </div>
              <button
                type="button"
                disabled={gpsLoading}
                onClick={detectCurrentDeviceGps}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-lg hover:bg-emerald-900 whitespace-nowrap"
              >
                {gpsLoading ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LocateFixed className="w-3.5 h-3.5" />
                )}
                {submissionLat !== null ? 'Refresh GPS' : 'Detect My GPS'}
              </button>
            </div>

            {locationMismatchKm > 0.5 && (
              <div className="flex items-start gap-2 p-3 text-xs bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 rounded-lg">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  The photograph location and your current/confirmed location differ by{' '}
                  <strong className="font-mono tabular-nums">{locationMismatchKm.toFixed(2)} km</strong>.
                  Please verify and drag the green marker to the exact waste site before confirming.
                </span>
              </div>
            )}

            {/* Search Address or Zimbabwe City Preset */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-7 flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={addressQuery}
                    onChange={(e) => setAddressQuery(e.target.value)}
                    placeholder="Search Zimbabwe street, suburb, or town (e.g. Mbare, Bulawayo)..."
                    className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <button
                  type="button"
                  disabled={searchingAddress}
                  onClick={() => void handleSearchAddress()}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-700 text-white rounded-lg whitespace-nowrap"
                >
                  {searchingAddress ? 'Searching...' : 'Search'}
                </button>
              </div>

              <div className="md:col-span-5">
                <select
                  onChange={(e) => {
                    const preset = ZIMBABWE_SUBURB_PRESETS[Number(e.target.value)];
                    if (!preset) return;
                    setConfirmedLat(preset.latitude);
                    setConfirmedLng(preset.longitude);
                    setCity(preset.city);
                    setSuburb(preset.suburb);
                    setWard(preset.ward);
                    setConfirmedAddress(`${preset.suburb}, ${preset.city}`);
                    setLocationConfirmed(false);
                  }}
                  defaultValue=""
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="" disabled>
                    Jump to Zimbabwe city / suburb preset...
                  </option>
                  {ZIMBABWE_SUBURB_PRESETS.map((p, idx) => (
                    <option key={`${p.city}-${p.suburb}`} value={idx}>
                      {p.city} — {p.suburb} ({p.ward})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {searchError && (
              <div className="p-2.5 text-xs bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-300 rounded-lg">
                {searchError}
              </div>
            )}

            {searchResults.length > 0 && (
              <div className="border border-slate-200 dark:border-slate-700 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 max-h-40 overflow-y-auto text-xs">
                {searchResults.map((res, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setConfirmedLat(res.lat);
                      setConfirmedLng(res.lng);
                      setConfirmedAddress(res.name);
                      if (res.city !== 'Zimbabwe') setCity(res.city);
                      setSuburb(res.name.split(',')[0]);
                      setSearchResults([]);
                      setLocationConfirmed(false);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2"
                  >
                    <span className="truncate">{res.name}</span>
                    <span className="font-mono text-slate-400 shrink-0">
                      {res.lat.toFixed(4)}, {res.lng.toFixed(4)}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Interactive Leaflet Confirmation Map */}
            <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="font-medium">
                  Click the map or drag the green marker to pinpoint the exact waste site
                </span>
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block" />
                    Photograph Location
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-600 inline-block" />
                    Submission Location
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <span className="w-3 h-3 rounded-full bg-emerald-700 inline-block" />
                    Confirmed Waste Location
                  </span>
                </div>
              </div>
              <div ref={stepMapRef} className="w-full h-72 sm:h-80 bg-slate-100" />
            </div>

            {/* 3 Location Comparison Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="font-semibold text-blue-700 dark:text-blue-400">
                  1. Photograph Location
                </div>
                {photoLat !== null && photoLng !== null ? (
                  <>
                    <div className="font-mono tabular-nums">
                      {photoLat.toFixed(5)}, {photoLng.toFixed(5)}
                    </div>
                    <div className="text-slate-500">Source: {photoLocationSource}</div>
                    <div className="text-slate-500">
                      Captured: {formatHarareTime(photoCapturedAt)}
                    </div>
                  </>
                ) : (
                  <div className="text-slate-500">Original photograph location unavailable</div>
                )}
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="font-semibold text-amber-700 dark:text-amber-400">
                  2. Report Submission Location
                </div>
                {submissionLat !== null && submissionLng !== null ? (
                  <>
                    <div className="font-mono tabular-nums">
                      {submissionLat.toFixed(5)}, {submissionLng.toFixed(5)}
                    </div>
                    <div className="text-slate-500">
                      Accuracy: ±{submissionAccuracyM ?? '?'} m
                    </div>
                  </>
                ) : (
                  <div className="text-slate-500">
                    Device GPS not captured (optional if manual location selected)
                  </div>
                )}
              </div>

              <div className="p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/30 space-y-1">
                <div className="font-semibold text-emerald-800 dark:text-emerald-300">
                  3. Confirmed Waste Location
                </div>
                <div className="font-mono tabular-nums">
                  {confirmedLat.toFixed(5)}, {confirmedLng.toFixed(5)}
                </div>
                <div className="text-slate-700 dark:text-slate-300 truncate">
                  {confirmedAddress}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setLocationConfirmed(true);
                    setStep(4);
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-emerald-800 text-white rounded-lg hover:bg-emerald-900"
                >
                  <MapPin className="w-4 h-4" />
                  Confirm Waste Location
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: WASTE REPORT DETAILS */}
        {step === 4 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Report Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={`e.g. ${wasteCategory} dumping near ${suburb}`}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Waste Report Type</label>
                <select
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value as ReportType)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  {REPORT_TYPES.map((rt) => (
                    <option key={rt} value={rt}>
                      {rt}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Waste Category</label>
                <select
                  value={wasteCategory}
                  onChange={(e) => setWasteCategory(e.target.value as WasteCategory)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  {STANDARD_WASTE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Severity</label>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as ReportSeverity)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  {SEVERITIES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Priority</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as ReportPriority)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Est. Weight (kg)</label>
                <input
                  type="number"
                  min={5}
                  max={25000}
                  value={estimatedWeightKg}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    setEstimatedWeightKg(Number.isFinite(parsed) ? parsed : 5);
                  }}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Confirmed Street / Address</label>
                <input
                  type="text"
                  value={confirmedAddress}
                  onChange={(e) => setConfirmedAddress(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Quantity Description</label>
                <input
                  type="text"
                  value={quantityEstimate}
                  onChange={(e) => setQuantityEstimate(e.target.value)}
                  placeholder="e.g. 8 black refuse bags / 1 skip"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Nearby Landmarks</label>
                <input
                  type="text"
                  value={landmarks}
                  onChange={(e) => setLandmarks(e.target.value)}
                  placeholder="e.g. Opposite primary school gate"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Waste Description</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe the waste condition, blockage risk, or access notes..."
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Additional Comments (Optional)</label>
              <input
                type="text"
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>

            {step4Error && (
              <div className="flex items-start gap-2 p-3 text-xs bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 rounded-lg">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{step4Error}</span>
              </div>
            )}

            <div className="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setStep4Error(null);
                  setStep(3);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!Number.isFinite(estimatedWeightKg) || estimatedWeightKg < 5 || estimatedWeightKg > 25000) {
                    setStep4Error('Estimated weight must be between 5 kg and 25,000 kg.');
                    return;
                  }
                  setStep4Error(null);
                  setStep(5);
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-emerald-800 text-white rounded-lg hover:bg-emerald-900"
              >
                Review Summary
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 5: REVIEW AND SUBMIT */}
        {step === 5 && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
              <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">Photographs & AI Classification</span>
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
                  >
                    Edit
                  </button>
                </div>
                <div className="flex gap-2 overflow-x-auto">
                  {photos.map((p) => (
                    <img
                      key={p.id}
                      src={p.previewDataUrl}
                      alt="Summary thumbnail"
                      className="w-20 h-16 object-cover rounded-lg border border-slate-200 dark:border-slate-700"
                    />
                  ))}
                </div>
                <div className="space-y-1 text-slate-600 dark:text-slate-300">
                  <div>
                    <strong>Category:</strong> {wasteCategory} ({reportType})
                  </div>
                  <div>
                    <strong>AI Prediction:</strong>{' '}
                    {aiPrediction
                      ? `${aiPrediction.wasteCategory}${aiPrediction.confidence !== null ? ` (${aiPrediction.confidence}%)` : ''}`
                      : 'Manual classification'}
                  </div>
                  <div>
                    <strong>Priority & Severity:</strong> {priority} priority · {severity} severity
                  </div>
                  <div>
                    <strong>Quantity:</strong> {quantityEstimate} ({estimatedWeightKg} kg)
                  </div>
                </div>
              </div>

              <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">Locations & Timestamps (Africa/Harare)</span>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
                  >
                    Edit
                  </button>
                </div>
                <div className="space-y-1.5 text-slate-600 dark:text-slate-300">
                  <div>
                    <strong>Confirmed Waste Location:</strong> {confirmedAddress} (
                    <span className="font-mono">
                      {confirmedLat.toFixed(5)}, {confirmedLng.toFixed(5)}
                    </span>
                    ){locationConfirmed ? ' · Verified on map' : ''}
                  </div>
                  <div>
                    <strong>Photograph Location:</strong>{' '}
                    {photoLat !== null && photoLng !== null
                      ? `${photoLat.toFixed(5)}, ${photoLng.toFixed(5)} (${photoLocationSource})`
                      : 'Original photograph location unavailable'}
                  </div>
                  <div>
                    <strong>Submission Device Location:</strong>{' '}
                    {submissionLat !== null && submissionLng !== null
                      ? `${submissionLat.toFixed(5)}, ${submissionLng.toFixed(5)} (±${submissionAccuracyM ?? '?'}m)`
                      : 'Unavailable / not granted'}
                  </div>
                  <div>
                    <strong>Submission Time:</strong> {formatHarareTime(new Date().toISOString())}
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-xl text-xs space-y-1">
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-sm">Report Description</span>
                <button
                  type="button"
                  onClick={() => setStep(4)}
                  className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
                >
                  Edit
                </button>
              </div>
              <div className="font-medium text-slate-900 dark:text-white">
                {title || `${wasteCategory} — ${reportType}`}
              </div>
              <p className="text-slate-600 dark:text-slate-300">{description}</p>
              {landmarks && <p className="text-slate-500">Landmarks: {landmarks}</p>}
            </div>

            {submitError && (
              <div className="flex items-start gap-2 p-3 text-xs bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 rounded-lg">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setStep(4)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleFinalSubmit()}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold bg-emerald-800 text-white rounded-lg hover:bg-emerald-900 disabled:opacity-60"
              >
                {submitting ? <CheckCircle2 className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                {submitting ? 'Submitting Report...' : 'Submit Waste Report'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
