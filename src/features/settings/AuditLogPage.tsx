import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Search } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ModuleNotEnabledNotice } from '../../components/ui/ModuleNotEnabledNotice';
import { usePlatform } from '../../contexts/PlatformContext';
import { utcIsoToLocalSantiago } from '../../utils/datetime';
import { SupabaseAuditLogView } from './SupabaseAuditLogView';

export const AuditLogPage: React.FC = () => {
  const { isSupabaseAuth, isSupabaseSettings, currentUser } = usePlatform();
  if (isSupabaseSettings) {
    if (!currentUser) return null;
    return <SupabaseAuditLogView />;
  }
  if (isSupabaseAuth) {
    if (!currentUser) return null;
    return (
      <AppShell
        title="Registro de auditoría"
        subtitle="Trazabilidad de acciones administrativas y cambios en la iglesia"
        headerActions={
          <Link
            to="/admin/configuracion"
            className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Configuración</span>
          </Link>
        }
        maxWidthClass="max-w-5xl"
      >
        <ModuleNotEnabledNotice
          title="Registro de auditoría aún no conectado a Supabase"
          description="El historial institucional de auditoría todavía no está conectado a Supabase en esta etapa. No se muestran registros ficticios en sesiones reales."
        />
      </AppShell>
    );
  }
  return <DemoAuditLogPage />;
};

const DemoAuditLogPage: React.FC = () => {
  const { db } = usePlatform();
  const [search, setSearch] = useState('');

  if (!db) return null;

  const logs = db.auditLogs.filter((l) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      l.summary.toLowerCase().includes(q) ||
      l.action.toLowerCase().includes(q) ||
      l.entity_type.toLowerCase().includes(q)
    );
  });

  return (
    <AppShell
      title="Registro de auditoría"
      subtitle="Trazabilidad de acciones administrativas, publicaciones, aprobaciones y cambios de permisos"
      headerActions={
        <Link
          to="/admin/configuracion"
          className="inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Configuración</span>
        </Link>
      }
      maxWidthClass="max-w-5xl"
    >
      <div className="flex flex-col gap-gutter-md">
        <div className="relative">
          <Search className="w-4 h-4 text-light-on-surface-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar por acción, entidad o descripción..."
            className="w-full rounded-lg border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface-elevated pl-9 pr-gutter-sm py-gutter-xs text-body-md"
          />
        </div>

        <div className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-light-surface-subtle dark:bg-dark-surface border-b border-light-outline dark:border-dark-outline">
              <tr>
                <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">Fecha/Hora</th>
                <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">Actor</th>
                <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">Acción</th>
                <th className="px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-muted">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline dark:divide-dark-outline text-body-md">
              {logs.map((log) => {
                const actor = db.profiles.find((p) => p.id === log.actor_profile_id);
                const local = utcIsoToLocalSantiago(log.created_at);
                return (
                  <tr key={log.id}>
                    <td className="px-gutter-md py-gutter-sm whitespace-nowrap tabular-nums text-label-md text-light-on-surface-muted">
                      {local.dateLocal} {local.timeLocal}
                    </td>
                    <td className="px-gutter-md py-gutter-sm font-medium">
                      {actor?.full_name ?? 'Sistema'}
                    </td>
                    <td className="px-gutter-md py-gutter-sm">
                      <span className="px-gutter-xs py-0.5 rounded bg-light-surface-subtle dark:bg-dark-surface font-label text-label-sm">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-gutter-md py-gutter-sm">{log.summary}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
};
