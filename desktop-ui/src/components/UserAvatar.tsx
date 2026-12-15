import { useEffect, useState } from 'react';

export interface UserAvatarProps {
  avatarUrl?: string | null;
  displayName?: string | null;
  size?: 'sm' | 'md';
}

export function UserAvatar({
  avatarUrl,
  displayName,
  size = 'sm',
}: UserAvatarProps) {
  const cleanedUrl = avatarUrl?.trim() || null;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    setFailedUrl(null);
  }, [cleanedUrl]);

  const showImg = Boolean(cleanedUrl) && failedUrl !== cleanedUrl;
  const label = displayName?.trim() || 'QQ 音乐用户';
  const initial = label.slice(0, 1).toUpperCase();
  const sizeClass = size === 'md' ? 'account-avatar md' : 'account-avatar';

  return (
    <span
      className={sizeClass}
      data-avatar-state={showImg ? 'image' : 'fallback'}
    >
      {showImg ? (
        <img
          key={cleanedUrl}
          src={cleanedUrl!}
          alt={`${label} 头像`}
          className="account-avatar-img"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setFailedUrl(cleanedUrl)}
        />
      ) : (
        initial
      )}
    </span>
  );
}
