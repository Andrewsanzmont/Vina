import React, { useEffect, useState } from 'react';
import { isValidHttpUrlOrEmpty } from '../../services/supabase/supabaseAuthService';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'VC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

interface UserAvatarProps {
  fullName: string;
  avatarUrl?: string | null;
  sizeClass?: string;
  textClass?: string;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  fullName,
  avatarUrl,
  sizeClass = 'w-9 h-9',
  textClass = 'text-label-sm',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const rawAvatar = avatarUrl?.trim() ?? '';
  const safeAvatar =
    !imgFailed && rawAvatar && isValidHttpUrlOrEmpty(rawAvatar) ? rawAvatar : null;

  useEffect(() => {
    setImgFailed(false);
  }, [rawAvatar]);

  if (safeAvatar) {
    return (
      <img
        src={safeAvatar}
        alt={fullName}
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover border border-light-outline dark:border-dark-outline shrink-0`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center font-label ${textClass} shrink-0`}
    >
      {getInitials(fullName)}
    </span>
  );
};
