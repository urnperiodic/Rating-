import { useState } from 'react';
import { Layers } from 'lucide-react';

interface CardImageProps {
  src?: string;
  alt: string;
  emoji?: string;
  className?: string;
  compact?: boolean;
}

export function CardImage({ src, alt, emoji, className = '', compact = false }: CardImageProps) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(src) && !failed;

  if (showImage && src) {
    return (
      <div className={`relative overflow-hidden bg-[#EAECE8] ${className}`}>
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  // Graceful editorial CSS/typographic fallback when no image is set or load fails
  const initial = alt.trim().charAt(0).toUpperCase() || '?';
  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden bg-gradient-to-br from-[#EAECE8] via-[#E3E8E2] to-[#D8E1DB] text-[#1B4D3E] ${className}`}
      aria-hidden="true"
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-30"
        style={{
          backgroundImage: 'radial-gradient(#1B4D3E 1px, transparent 1px)',
          backgroundSize: compact ? '10px 10px' : '16px 16px',
        }}
      />
      {emoji ? (
        <span className={compact ? 'relative text-xl leading-none' : 'relative text-4xl leading-none'}>
          {emoji}
        </span>
      ) : (
        <span
          className={`relative flex items-center justify-center font-display font-bold text-[#1B4D3E]/70 ${
            compact ? 'text-base' : 'text-3xl'
          }`}
        >
          {initial || <Layers className={compact ? 'h-4 w-4' : 'h-7 w-7'} />}
        </span>
      )}
    </div>
  );
}
