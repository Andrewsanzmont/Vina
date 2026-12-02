import React from 'react';
import { CheckCircle2, Clock, Repeat, XCircle, CircleDashed } from 'lucide-react';
import type {
  AccountStatus,
  AssignmentConfirmationStatus,
  PlanningStatus,
} from '../../types/domain';

export const ConfirmationBadge: React.FC<{ status: AssignmentConfirmationStatus }> = ({
  status,
}) => {
  switch (status) {
    case 'confirmed':
      return (
        <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full bg-light-success-container text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container font-label text-label-sm shrink-0">
          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Confirmado</span>
        </span>
      );
    case 'pending':
      return (
        <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full bg-light-warning-container text-light-on-warning-container dark:bg-dark-warning-container dark:text-dark-on-warning-container font-label text-label-sm shrink-0">
          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Pendiente</span>
        </span>
      );
    case 'replacement_requested':
      return (
        <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container font-label text-label-sm shrink-0">
          <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Reemplazo solicitado</span>
        </span>
      );
    case 'rejected':
      return (
        <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full bg-light-error-container text-light-on-error-container dark:bg-dark-error-container dark:text-dark-on-error-container font-label text-label-sm shrink-0">
          <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Rechazado</span>
        </span>
      );
    case 'cancelled':
      return (
        <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full bg-light-surface-subtle text-light-on-surface-muted dark:bg-dark-surface dark:text-dark-on-surface-muted font-label text-label-sm shrink-0">
          <span>Cancelado</span>
        </span>
      );
  }
};

export const PlanningStatusBadge: React.FC<{ status: PlanningStatus }> = ({ status }) => {
  switch (status) {
    case 'published':
      return (
        <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full bg-light-success-container text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container font-label text-label-sm">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Publicada</span>
        </span>
      );
    case 'draft':
      return (
        <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full bg-light-warning-container text-light-on-warning-container dark:bg-dark-warning-container dark:text-dark-on-warning-container font-label text-label-sm">
          <span>Borrador</span>
        </span>
      );
    case 'draft_with_pending_changes':
      return (
        <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container font-label text-label-sm">
          <span>Cambios pendientes</span>
        </span>
      );
    case 'unplanned':
      return (
        <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full bg-light-surface-subtle text-light-on-surface-muted dark:bg-dark-surface dark:text-dark-on-surface-muted font-label text-label-sm">
          <CircleDashed className="w-3.5 h-3.5" />
          <span>Sin iniciar</span>
        </span>
      );
  }
};

export const AccountStatusBadge: React.FC<{ status: AccountStatus }> = ({ status }) => {
  switch (status) {
    case 'active':
      return (
        <span className="inline-flex items-center px-gutter-sm py-0.5 rounded-full bg-light-success-container text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container font-label text-label-sm">
          Validado
        </span>
      );
    case 'pending':
      return (
        <span className="inline-flex items-center px-gutter-sm py-0.5 rounded-full bg-light-warning-container text-light-on-warning-container dark:bg-dark-warning-container dark:text-dark-on-warning-container font-label text-label-sm">
          Pendiente
        </span>
      );
    case 'suspended':
      return (
        <span className="inline-flex items-center px-gutter-sm py-0.5 rounded-full bg-light-error-container text-light-on-error-container dark:bg-dark-error-container dark:text-dark-on-error-container font-label text-label-sm">
          Suspendido
        </span>
      );
    case 'rejected':
      return (
        <span className="inline-flex items-center px-gutter-sm py-0.5 rounded-full bg-light-surface-subtle text-light-on-surface-muted dark:bg-dark-surface dark:text-dark-on-surface-muted font-label text-label-sm">
          Rechazado
        </span>
      );
  }
};
