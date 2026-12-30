import React from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  CalendarX,
  CheckCircle2,
  Clock,
  Repeat,
  UserCheck,
  UserX,
  Users,
  XCircle,
} from 'lucide-react';

export interface NotificationVisualStyle {
  badgeClasses: string;
  iconWrapperClasses: string;
  iconColorClasses: string;
}

const STYLE_PRIMARY: NotificationVisualStyle = {
  badgeClasses:
    'bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container',
  iconWrapperClasses:
    'bg-light-primary-container/60 dark:bg-dark-primary-container/50',
  iconColorClasses: 'text-light-primary dark:text-dark-primary',
};

const STYLE_SUCCESS: NotificationVisualStyle = {
  badgeClasses:
    'bg-light-success-container text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container',
  iconWrapperClasses:
    'bg-light-success-container/70 dark:bg-dark-success-container/60',
  iconColorClasses: 'text-light-success dark:text-dark-success',
};

const STYLE_WARNING: NotificationVisualStyle = {
  badgeClasses:
    'bg-light-warning-container text-light-on-warning-container dark:bg-dark-warning-container dark:text-dark-on-warning-container',
  iconWrapperClasses:
    'bg-light-warning-container/70 dark:bg-dark-warning-container/60',
  iconColorClasses: 'text-light-warning dark:text-dark-warning',
};

const STYLE_ERROR: NotificationVisualStyle = {
  badgeClasses:
    'bg-light-error-container text-light-on-error-container dark:bg-dark-error-container dark:text-dark-on-error-container',
  iconWrapperClasses:
    'bg-light-error-container/70 dark:bg-dark-error-container/60',
  iconColorClasses: 'text-light-error dark:text-dark-error',
};

const STYLE_NEUTRAL: NotificationVisualStyle = {
  badgeClasses:
    'bg-light-surface-subtle text-light-on-surface-muted dark:bg-dark-surface dark:text-dark-on-surface-muted',
  iconWrapperClasses:
    'bg-light-surface-subtle dark:bg-dark-surface',
  iconColorClasses: 'text-light-on-surface-muted dark:text-dark-on-surface-muted',
};

export function getNotificationVisualStyle(type: string): NotificationVisualStyle {
  switch (type) {
    case 'planning_published':
    case 'service_reminder':
      return STYLE_PRIMARY;
    case 'assignment_confirmed':
    case 'replacement_approved':
    case 'replacement_assigned':
      return STYLE_SUCCESS;
    case 'assignment_updated':
    case 'replacement_requested':
    case 'availability_conflict':
      return STYLE_WARNING;
    case 'assignment_rejected':
    case 'event_cancelled':
    case 'replacement_rejected':
      return STYLE_ERROR;
    case 'ministry_join_result':
      return STYLE_PRIMARY;
    default:
      return STYLE_NEUTRAL;
  }
}

export function renderNotificationTypeIcon(
  type: string,
  sizeClass = 'w-4 h-4'
): React.ReactElement {
  const style = getNotificationVisualStyle(type);
  const iconClass = `${sizeClass} ${style.iconColorClasses} shrink-0`;

  switch (type) {
    case 'planning_published':
      return <CalendarPlus className={iconClass} aria-hidden="true" />;
    case 'assignment_confirmed':
      return <CalendarCheck className={iconClass} aria-hidden="true" />;
    case 'assignment_rejected':
      return <UserX className={iconClass} aria-hidden="true" />;
    case 'assignment_updated':
      return <CalendarClock className={iconClass} aria-hidden="true" />;
    case 'event_cancelled':
      return <CalendarX className={iconClass} aria-hidden="true" />;
    case 'replacement_requested':
      return <Repeat className={iconClass} aria-hidden="true" />;
    case 'replacement_approved':
      return <CheckCircle2 className={iconClass} aria-hidden="true" />;
    case 'replacement_rejected':
      return <XCircle className={iconClass} aria-hidden="true" />;
    case 'replacement_assigned':
      return <UserCheck className={iconClass} aria-hidden="true" />;
    case 'availability_conflict':
      return <AlertTriangle className={iconClass} aria-hidden="true" />;
    case 'service_reminder':
      return <Clock className={iconClass} aria-hidden="true" />;
    case 'ministry_join_result':
      return <Users className={iconClass} aria-hidden="true" />;
    default:
      return <Bell className={iconClass} aria-hidden="true" />;
  }
}
