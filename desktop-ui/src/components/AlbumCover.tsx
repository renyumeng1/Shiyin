import { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';

export interface AlbumCoverProps {
  coverUrl: string | null;
  coverKey: string;
  alt: string;
  className?: string;
  iconSize?: number;
}

/**
 * Displays a real album/playlist cover isolated by coverKey (albumMid/url).
 * When coverUrl is null or fails to load, renders a dedicated placeholder and
 * never reuses or borrows another album's artwork.
 */
export function AlbumCover({
  coverUrl,
  coverKey,
  alt,
  className = '',
  iconSize = 22,
}: AlbumCoverProps) {
  const [failedKey, setFailedKey] = useState<string | null>(null);

  useEffect(() => {
    setFailedKey(null);
  }, [coverKey, coverUrl]);

  const showImage = Boolean(coverUrl) && failedKey !== coverKey;

  return (
    <span
      className={`album-cover ${className}`.trim()}
      data-cover-state={showImage ? 'loaded' : 'missing'}
    >
      {showImage ? (
        <img
          key={coverKey}
          src={coverUrl!}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedKey(coverKey)}
        />
      ) : (
        <span
          className="album-cover-placeholder"
          role="img"
          aria-label={`${alt} 暂无封面`}
        >
          <Disc3 size={iconSize} strokeWidth={1.6} />
        </span>
      )}
    </span>
  );
}
