import React from 'react';
import {
  Camera,
  HandHeart,
  Layers,
  Mic,
  Music,
  Shield,
  Sliders,
  Users,
  Video,
} from 'lucide-react';

export const MinistryIcon: React.FC<{ icon: string; className?: string }> = ({
  icon,
  className = 'w-5 h-5',
}) => {
  switch (icon) {
    case 'music':
      return <Music className={className} />;
    case 'sliders':
      return <Sliders className={className} />;
    case 'hand-heart':
      return <HandHeart className={className} />;
    case 'camera':
      return <Camera className={className} />;
    case 'mic':
      return <Mic className={className} />;
    case 'video':
      return <Video className={className} />;
    case 'shield':
      return <Shield className={className} />;
    case 'users':
      return <Users className={className} />;
    default:
      return <Layers className={className} />;
  }
};
