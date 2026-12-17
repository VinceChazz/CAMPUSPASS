'use client';

import React, { useState } from 'react';
import { posterSrc } from '../lib/format';

interface Props {
  url: string | null | undefined;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

/** Event poster with a branded gradient fallback when no poster is set. */
export default function PosterImage({ url, alt, className, fallbackLabel }: Props) {
  const [failed, setFailed] = useState(false);
  const src = posterSrc(url);

  if (!src || failed) {
    return (
      <div className={`poster-fallback ${className ?? ''}`.trim()} role="img" aria-label={alt}>
        {fallbackLabel ?? 'CampusPass'}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className={className} loading="lazy" onError={() => setFailed(true)} />
  );
}
