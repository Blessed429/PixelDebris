import exifr from 'exifr';
import { apiFetch, readApiJson } from './apiClient';

export interface ProcessedPhotoUpload {
  id: string;
  storageUri: string;
  previewDataUrl: string;
  mimeType: string;
  fileSizeBytes: number;
  photoLat: number | null;
  photoLng: number | null;
  photoCapturedAt: string | null;
  photoLocationSource: string;
}

export async function extractExifLocation(file: Blob): Promise<{
  lat: number | null;
  lng: number | null;
  capturedAt: string | null;
  source: string;
}> {
  try {
    const gps = await exifr.gps(file);
    const meta = await exifr.parse(file, ['DateTimeOriginal', 'CreateDate']).catch(() => null);
    const capturedRaw = meta?.DateTimeOriginal ?? meta?.CreateDate ?? null;
    const capturedAt =
      capturedRaw instanceof Date
        ? capturedRaw.toISOString()
        : typeof capturedRaw === 'string'
          ? capturedRaw
          : null;

    if (gps && Number.isFinite(gps.latitude) && Number.isFinite(gps.longitude)) {
      return {
        lat: Number(gps.latitude.toFixed(6)),
        lng: Number(gps.longitude.toFixed(6)),
        capturedAt,
        source: 'EXIF GPS Metadata',
      };
    }
    return {
      lat: null,
      lng: null,
      capturedAt,
      source: 'Original photograph location unavailable',
    };
  } catch {
    return {
      lat: null,
      lng: null,
      capturedAt: null,
      source: 'Original photograph location unavailable',
    };
  }
}

export async function compressImageToDataUrl(
  source: Blob | HTMLVideoElement,
  maxDimension = 1280,
  quality = 0.82,
): Promise<{ dataUrl: string; mimeType: string }> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable for image compression.');
  }

  if (source instanceof HTMLVideoElement) {
    if (source.readyState < 2 || source.videoWidth === 0 || source.videoHeight === 0) {
      throw new Error('Camera stream is still initialising. Please wait a second and try capturing again.');
    }
    const width = source.videoWidth;
    const height = source.videoHeight;
    const scale = Math.min(1, maxDimension / Math.max(width, height));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    // Drawing onto Canvas strips EXIF metadata cleanly
    return {
      dataUrl: canvas.toDataURL('image/jpeg', quality),
      mimeType: 'image/jpeg',
    };
  }

  const targetMime = source.type === 'image/png' ? 'image/png' : 'image/jpeg';
  try {
    const bitmap = await createImageBitmap(source);
    try {
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return {
        dataUrl: canvas.toDataURL(targetMime, quality),
        mimeType: targetMime,
      };
    } finally {
      bitmap.close();
    }
  } catch {
    const objectUrl = URL.createObjectURL(source);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Unable to decode selected image file. Please choose a valid JPEG, PNG, or WebP photograph.'));
        el.src = objectUrl;
      });
      const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return {
        dataUrl: canvas.toDataURL(targetMime, quality),
        mimeType: targetMime,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export async function uploadCompressedImage(dataUrl: string): Promise<{
  storageUri: string;
  mimeType: string;
  fileSizeBytes: number;
}> {
  const res = await apiFetch('/api/uploads/image', {
    method: 'POST',
    body: JSON.stringify({ imageDataUrl: dataUrl }),
  });
  const data = await readApiJson<{
    storageUri: string;
    mimeType: string;
    fileSizeBytes: number;
    error?: string;
  }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'Failed to upload image.');
  }
  return data;
}
