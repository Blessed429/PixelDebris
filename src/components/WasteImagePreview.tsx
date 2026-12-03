import { useEffect, useState } from 'react';
import { CameraOff } from 'lucide-react';
import { apiFetch } from '../lib/apiClient';

interface WasteImagePreviewProps {
  src: string;
  alt: string;
  className?: string;
}

export function WasteImagePreview({ src, alt, className = '' }: WasteImagePreviewProps) {
  const [resolvedSrc, setResolvedSrc] = useState<string>(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    setResolvedSrc(src);

    if (!src || !src.startsWith('/api/uploads/')) {
      return;
    }

    let objectUrl: string | null = null;
    let cancelled = false;

    // Fetch protected image with Bearer token so it works even if third-party cookies are restricted
    apiFetch(src)
      .then((res) => {
        if (!res.ok) throw new Error('Image fetch failed');
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setResolvedSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 p-4 text-center ${className}`}
      >
        <CameraOff className="w-6 h-6 mb-2 text-slate-400" />
        <span className="text-xs font-medium line-clamp-2">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover bg-slate-100 dark:bg-slate-800 ${className}`}
    />
  );
}
