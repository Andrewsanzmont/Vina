import React from 'react';
import { Church } from 'lucide-react';

interface VinaBrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<VinaBrandMarkProps['size']>, { box: string; icon: string }> = {
  sm: { box: 'w-8 h-8 rounded-lg', icon: 'w-4 h-4' },
  md: { box: 'w-10 h-10 rounded-xl', icon: 'w-5 h-5' },
  lg: { box: 'w-12 h-12 rounded-xl', icon: 'w-6 h-6' },
};

export const VinaBrandMark: React.FC<VinaBrandMarkProps> = ({ size = 'md', className = '' }) => {
  const dims = SIZE_CLASSES[size];
  return (
    <div
      className={`${dims.box} bg-naranja-institucional text-white flex items-center justify-center shrink-0 ${className}`}
      aria-hidden="true"
    >
      <Church className={`${dims.icon} text-white`} />
    </div>
  );
};
