import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Plus, Trash2 } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { MinistryIcon } from '../../components/ui/MinistryIcon';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { usePlatform } from '../../contexts/PlatformContext';
import { useToast } from '../../contexts/ToastContext';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { MINISTRY_TEMPLATES } from '../../services/mock/ministryTemplates';
import { createUuid } from '../../lib/uuid';

const ICON_OPTIONS = [
  { key: 'music', label: 'Música' },
  { key: 'sliders', label: 'Consola' },
  { key: 'hand-heart', label: 'Bienvenida' },
  { key: 'camera', label: 'Cámara' },
  { key: 'mic', label: 'Micrófono' },
  { key: 'video', label: 'Video' },
  { key: 'users', label: 'Equipo' },
  { key: 'layers', label: 'General' },
];

const COLOR_OPTIONS = ['#DC8541', '#202020', '#15803D', '#B45309', '#52525B', '#1D4ED8'];

export const CreateMinistryWizardPage: React.FC = () => {
  const { db, currentUser, isSupabaseMinistries, updateDatabase } = usePlatform();
  const {
    activeUsers: sbActiveUsers,
    isLoading: sbLoading,
    createMinistryWithStructure,
  } = useSupabaseMinistries();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('layers');
  const [color, setColor] = useState('#DC8541');
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<string>('custom');

  const [areas, setAreas] = useState<string[]>([]);
  const [newArea, setNewArea] = useState('');
  const [teams, setTeams] = useState<string[]>([]);
  const [newTeam, setNewTeam] = useState('');
  const [roles, setRoles] = useState<Array<{ name: string; description?: string; arrivalMinutes: number }>>([]);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [newRoleArrival, setNewRoleArrival] = useState(45);
  const [leaderIds, setLeaderIds] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!currentUser || (!isSupabaseMinistries && !db)) return null;

  if (isSupabaseMinistries) {
    const supabaseStepTitles = [
      '1. Identidad',
      '2. Ícono y color',
      '3. Estructura',
      '4. Líderes',
      '5. Revisión',
    ];

    const handleCreateSupabase = async () => {
      if (!name.trim()) {
        showToast('Debes ingresar un nombre para el ministerio.', 'error');
        setStep(1);
        return;
      }

      setIsSubmitting(true);
      try {
        const result = await createMinistryWithStructure({
          name: name.trim(),
          description: description.trim() || undefined,
          icon,
          color,
          areas: areas.map((a) => ({ name: a })),
          teams: teams.map((t) => ({ name: t })),
          roles: roles.map((r) => ({ name: r.name, description: r.description })),
          leaderUserIds: leaderIds,
        });

        if (result.warnings.length > 0) {
          showToast(
            `Ministerio "${result.ministry.name}" creado con avisos`,
            'warning',
            result.warnings.slice(0, 2).join(' · ')
          );
        } else {
          showToast(`Ministerio "${result.ministry.name}" creado en Supabase.`, 'success');
        }
        navigate(`/ministerios/${result.ministry.id}`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'No se pudo crear el ministerio en Supabase.',
          'error'
        );
      } finally {
        setIsSubmitting(false);
      }
    };

    return (
      <AppShell
        title="Crear nuevo ministerio"
        subtitle={`Paso ${step} de 5 · Estructura 100% dinámica en Supabase`}
        headerActions={
          <Link
            to="/ministerios"
            className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Volver a ministerios</span>
          </Link>
        }
        maxWidthClass="max-w-4xl"
      >
        <div className="flex flex-col gap-gutter-lg">
          <nav aria-label="Pasos del asistente" className="grid grid-cols-2 sm:grid-cols-5 gap-gutter-xs">
            {supabaseStepTitles.map((label, idx) => {
              const num = idx + 1;
              const active = step === num;
              const done = step > num;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => setStep(num)}
                  className={`px-gutter-sm py-gutter-xs rounded-lg border text-left font-label text-label-sm transition-colors ${
                    active
                      ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                      : done
                      ? 'border-light-success/40 bg-light-surface dark:bg-dark-surface-elevated text-light-success dark:text-dark-success'
                      : 'border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated text-light-on-surface-muted dark:text-dark-on-surface-muted'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
            {step === 1 && (
              <>
                <h2 className="font-headline text-headline-md">Nombre y propósito</h2>
                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Nombre del ministerio</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ej. Viña Kids, Intercesión, Hospitalidad..."
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
                  />
                </label>
                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Descripción breve (opcional)</span>
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe el alcance y servicio de este ministerio..."
                    className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
                  />
                </label>
              </>
            )}

            {step === 2 && (
              <>
                <h2 className="font-headline text-headline-md">Ícono y color identificatorio</h2>
                <div className="flex items-center gap-gutter-md p-gutter-md rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle dark:bg-dark-surface">
                  <div
                    className="w-12 h-12 rounded-lg flex items-center justify-center text-white"
                    style={{ backgroundColor: color }}
                  >
                    <MinistryIcon icon={icon} className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="font-title text-title-md">{name || 'Nuevo ministerio'}</p>
                    <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                      Vista previa de insignia institucional
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Ícono</span>
                  <div className="grid grid-cols-4 sm:grid-cols-8 gap-gutter-xs">
                    {ICON_OPTIONS.map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setIcon(opt.key)}
                        className={`p-gutter-sm rounded-lg border flex flex-col items-center gap-1 text-label-sm ${
                          icon === opt.key
                            ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container'
                            : 'border-light-outline dark:border-dark-outline'
                        }`}
                      >
                        <MinistryIcon icon={opt.key} className="w-4 h-4" />
                        <span className="truncate w-full text-center">{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md">Color</span>
                  <div className="flex flex-wrap gap-gutter-sm">
                    {COLOR_OPTIONS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setColor(c)}
                        aria-label={`Color ${c}`}
                        className={`w-9 h-9 rounded-lg border-2 flex items-center justify-center text-white ${
                          color === c ? 'border-negro-institucional dark:border-white' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: c }}
                      >
                        {color === c && <Check className="w-4 h-4" />}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <div>
                  <h2 className="font-headline text-headline-md">
                    Estructura inicial (completamente opcional)
                  </h2>
                  <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted mt-0.5">
                    Define libremente las subáreas, equipos y funciones que necesite este ministerio. También puedes dejarlo vacío y configurarlo después en el detalle.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
                  {/* Subáreas */}
                  <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-gutter-sm">
                    <span className="font-title text-title-md">Subáreas (opcional)</span>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={newArea}
                        onChange={(e) => setNewArea(e.target.value)}
                        placeholder="Nombre de subárea..."
                        className="flex-1 min-w-0 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newArea.trim()) return;
                          setAreas((prev) => [...prev, newArea.trim()]);
                          setNewArea('');
                        }}
                        className="px-gutter-sm py-1 rounded border border-light-outline-strong text-label-sm"
                      >
                        +
                      </button>
                    </div>
                    {areas.map((a, i) => (
                      <div key={`${a}-${i}`} className="flex items-center justify-between text-body-md bg-light-surface-subtle dark:bg-dark-surface px-gutter-xs py-1 rounded">
                        <span className="truncate">{a}</span>
                        <button
                          type="button"
                          onClick={() => setAreas((prev) => prev.filter((_, idx) => idx !== i))}
                          aria-label="Quitar subárea"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-light-on-surface-muted" />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Equipos */}
                  <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-gutter-sm">
                    <span className="font-title text-title-md">Equipos (opcional)</span>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={newTeam}
                        onChange={(e) => setNewTeam(e.target.value)}
                        placeholder="Nombre del equipo..."
                        className="flex-1 min-w-0 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newTeam.trim()) return;
                          setTeams((prev) => [...prev, newTeam.trim()]);
                          setNewTeam('');
                        }}
                        className="px-gutter-sm py-1 rounded border border-light-outline-strong text-label-sm"
                      >
                        +
                      </button>
                    </div>
                    {teams.map((t, i) => (
                      <div key={`${t}-${i}`} className="flex items-center justify-between text-body-md bg-light-surface-subtle dark:bg-dark-surface px-gutter-xs py-1 rounded">
                        <span className="truncate">{t}</span>
                        <button
                          type="button"
                          onClick={() => setTeams((prev) => prev.filter((_, idx) => idx !== i))}
                          aria-label="Quitar equipo"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-light-on-surface-muted" />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Funciones */}
                  <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-gutter-sm">
                    <span className="font-title text-title-md">Funciones (opcional)</span>
                    <div className="flex flex-col gap-1">
                      <div className="flex gap-1">
                        <input
                          type="text"
                          value={newRoleName}
                          onChange={(e) => setNewRoleName(e.target.value)}
                          placeholder="Nombre de la función..."
                          className="flex-1 min-w-0 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!newRoleName.trim()) return;
                            setRoles((prev) => [
                              ...prev,
                              {
                                name: newRoleName.trim(),
                                description: newRoleDesc.trim() || undefined,
                                arrivalMinutes: 60,
                              },
                            ]);
                            setNewRoleName('');
                            setNewRoleDesc('');
                          }}
                          className="px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary text-label-sm"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={newRoleDesc}
                        onChange={(e) => setNewRoleDesc(e.target.value)}
                        placeholder="Descripción breve (opcional)..."
                        className="w-full rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-label-md"
                      />
                    </div>
                    {roles.map((r, i) => (
                      <div key={`${r.name}-${i}`} className="flex items-center justify-between text-body-md bg-light-surface-subtle dark:bg-dark-surface px-gutter-xs py-1 rounded">
                        <div className="min-w-0">
                          <span className="truncate block">{r.name}</span>
                          {r.description && (
                            <span className="text-label-sm text-light-on-surface-muted truncate block">
                              {r.description}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setRoles((prev) => prev.filter((_, idx) => idx !== i))}
                          aria-label="Quitar función"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-light-on-surface-muted" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            {step === 4 && (
              <>
                <h2 className="font-headline text-headline-md">Asignar líderes de ministerio</h2>
                <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                  Selecciona usuarios activos reales de Iglesia Viña Los Ángeles (puedes modificarlo después). Al designar un líder se registrará también como miembro del ministerio.
                </p>
                {sbLoading ? (
                  <p className="text-body-md text-light-on-surface-muted">
                    Cargando usuarios activos de la organización...
                  </p>
                ) : sbActiveUsers.length === 0 ? (
                  <p className="text-body-md text-light-on-surface-muted">
                    No hay otros usuarios activos disponibles todavía.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-xs max-h-72 overflow-y-auto pr-1">
                    {sbActiveUsers.map((u) => {
                      const checked = leaderIds.includes(u.userId);
                      return (
                        <label
                          key={u.userId}
                          className={`p-gutter-sm rounded-lg border flex items-center justify-between gap-2 cursor-pointer ${
                            checked
                              ? 'border-light-primary bg-light-primary-container/30 dark:bg-dark-primary-container/30'
                              : 'border-light-outline dark:border-dark-outline'
                          }`}
                        >
                          <div className="flex items-center gap-gutter-sm min-w-0">
                            <UserAvatar fullName={u.fullName} avatarUrl={u.avatarUrl} sizeClass="w-8 h-8" />
                            <span className="font-title text-title-md truncate">{u.fullName}</span>
                          </div>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setLeaderIds((prev) =>
                                checked ? prev.filter((id) => id !== u.userId) : [...prev, u.userId]
                              )
                            }
                            className="rounded text-light-primary shrink-0"
                          />
                        </label>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {step === 5 && (
              <>
                <h2 className="font-headline text-headline-md">Revisión final</h2>
                <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-md flex flex-col gap-gutter-sm">
                  <div className="flex items-center gap-gutter-sm">
                    <div
                      className="w-10 h-10 rounded-lg flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: color }}
                    >
                      <MinistryIcon icon={icon} className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-title text-title-lg">{name || '(Sin nombre)'}</h3>
                      <p className="text-body-md text-light-on-surface-muted">
                        {description || 'Sin descripción'}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm pt-gutter-sm border-t border-light-outline dark:border-dark-outline text-body-md">
                    <div>
                      <span className="text-label-sm text-light-on-surface-muted block">Subáreas</span>
                      <strong>{areas.length}</strong>
                    </div>
                    <div>
                      <span className="text-label-sm text-light-on-surface-muted block">Equipos</span>
                      <strong>{teams.length}</strong>
                    </div>
                    <div>
                      <span className="text-label-sm text-light-on-surface-muted block">Funciones</span>
                      <strong>{roles.length}</strong>
                    </div>
                    <div>
                      <span className="text-label-sm text-light-on-surface-muted block">Líderes</span>
                      <strong>{leaderIds.length}</strong>
                    </div>
                  </div>
                </div>
              </>
            )}

            <div className="flex items-center justify-between pt-gutter-md border-t border-light-outline dark:border-dark-outline">
              <button
                type="button"
                disabled={step === 1 || isSubmitting}
                onClick={() => setStep((s) => Math.max(1, s - 1))}
                className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md disabled:opacity-40"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Anterior</span>
              </button>

              {step < 5 ? (
                <button
                  type="button"
                  onClick={() => {
                    if (step === 1 && !name.trim()) {
                      showToast('Ingresa un nombre para el ministerio.', 'error');
                      return;
                    }
                    setStep((s) => Math.min(5, s + 1));
                  }}
                  className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
                >
                  <span>Siguiente</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleCreateSupabase()}
                  className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>{isSubmitting ? 'Creando en Supabase...' : 'Crear ministerio'}</span>
                </button>
              )}
            </div>
          </section>
        </div>
      </AppShell>
    );
  }

  // Modo demostración local
  if (!db) return null;

  const activeProfiles = db.profiles.filter((p) => p.account_status === 'active');

  const applyTemplate = (templateKey: string) => {
    setSelectedTemplateKey(templateKey);
    const tpl = MINISTRY_TEMPLATES.find((t) => t.key === templateKey);
    if (!tpl) return;
    if (!name.trim() && tpl.defaultMinistryName) {
      setName(tpl.defaultMinistryName);
    }
    if (!description.trim() && tpl.description) {
      setDescription(tpl.description);
    }
    setIcon(tpl.icon);
    setColor(tpl.color);
    setAreas([...tpl.suggestedAreas]);
    setTeams([...tpl.suggestedTeams]);
    setRoles(tpl.suggestedRoles.map((r) => ({ name: r, arrivalMinutes: 60 })));
  };

  const handleCreate = async () => {
    if (!name.trim()) {
      showToast('Debes ingresar un nombre para el ministerio.', 'error');
      setStep(1);
      return;
    }

    const nowIso = new Date().toISOString();
    const ministryId = createUuid();

    const createdAreas = areas
      .map((a) => a.trim())
      .filter(Boolean)
      .map((areaName) => ({
        id: createUuid(),
        ministry_id: ministryId,
        parent_area_id: null,
        name: areaName,
        created_at: nowIso,
      }));

    const createdTeams = teams
      .map((t) => t.trim())
      .filter(Boolean)
      .map((teamName) => ({
        id: createUuid(),
        ministry_id: ministryId,
        area_id: null,
        name: teamName,
        created_at: nowIso,
      }));

    const createdRoles = roles
      .map((r) => ({ ...r, name: r.name.trim() }))
      .filter((r) => Boolean(r.name))
      .map((r) => ({
        id: createUuid(),
        ministry_id: ministryId,
        area_id: null,
        team_id: null,
        name: r.name,
        default_arrival_minutes_before: r.arrivalMinutes,
        created_at: nowIso,
      }));

    const leaderPerms = leaderIds.map((pid) => ({
      id: createUuid(),
      organization_id: db.organization.id,
      profile_id: pid,
      role: 'ministry_leader' as const,
      ministry_id: ministryId,
      granted_by: currentUser.id,
      created_at: nowIso,
    }));

    const leaderMemberships = leaderIds
      .filter(
        (pid) =>
          !db.ministryMemberships.some(
            (mm) => mm.ministry_id === ministryId && mm.profile_id === pid
          )
      )
      .map((pid) => ({
        id: createUuid(),
        ministry_id: ministryId,
        profile_id: pid,
        status: 'active' as const,
        joined_at: nowIso,
      }));

    await updateDatabase((prev) => ({
      ...prev,
      ministries: [
        ...prev.ministries,
        {
          id: ministryId,
          organization_id: prev.organization.id,
          name: name.trim(),
          description: description.trim(),
          icon,
          color,
          status: 'active',
          created_at: nowIso,
          updated_at: nowIso,
        },
      ],
      ministryAreas: [...prev.ministryAreas, ...createdAreas],
      teams: [...prev.teams, ...createdTeams],
      serviceRoles: [...prev.serviceRoles, ...createdRoles],
      permissionAssignments: [...prev.permissionAssignments, ...leaderPerms],
      ministryMemberships: [...prev.ministryMemberships, ...leaderMemberships],
      auditLogs: [
        {
          id: createUuid(),
          organization_id: prev.organization.id,
          actor_profile_id: currentUser.id,
          action: 'CREATE_MINISTRY',
          entity_type: 'ministry',
          entity_id: ministryId,
          summary: `Creó el ministerio "${name.trim()}" con ${createdRoles.length} función(es).`,
          created_at: nowIso,
        },
        ...prev.auditLogs,
      ],
    }));

    showToast(`Ministerio "${name.trim()}" creado correctamente.`, 'success');
    navigate(`/ministerios/${ministryId}`);
  };

  const stepTitles = [
    '1. Identidad',
    '2. Ícono y color',
    '3. Plantilla',
    '4. Estructura',
    '5. Líderes',
    '6. Revisión',
  ];

  return (
    <AppShell
      title="Crear nuevo ministerio"
      subtitle={`Paso ${step} de 6 · Configuración dinámica de estructura`}
      headerActions={
        <Link
          to="/ministerios"
          className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Volver a ministerios</span>
        </Link>
      }
      maxWidthClass="max-w-4xl"
    >
      <div className="flex flex-col gap-gutter-lg">
        {/* Stepper */}
        <nav aria-label="Pasos del asistente" className="grid grid-cols-2 sm:grid-cols-6 gap-gutter-xs">
          {stepTitles.map((label, idx) => {
            const num = idx + 1;
            const active = step === num;
            const done = step > num;
            return (
              <button
                key={label}
                type="button"
                onClick={() => setStep(num)}
                className={`px-gutter-sm py-gutter-xs rounded-lg border text-left font-label text-label-sm transition-colors ${
                  active
                    ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container'
                    : done
                    ? 'border-light-success/40 bg-light-surface dark:bg-dark-surface-elevated text-light-success dark:text-dark-success'
                    : 'border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated text-light-on-surface-muted dark:text-dark-on-surface-muted'
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>

        <section className="rounded-xl border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface-elevated p-gutter-lg flex flex-col gap-gutter-md">
          {step === 1 && (
            <>
              <h2 className="font-headline text-headline-md">Nombre y propósito</h2>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Nombre del ministerio</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej. Viña Kids, Intercesión, Hospitalidad..."
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
                />
              </label>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Descripción breve</span>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe el alcance y servicio de este ministerio..."
                  className="rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-sm py-gutter-sm text-body-md"
                />
              </label>
            </>
          )}

          {step === 2 && (
            <>
              <h2 className="font-headline text-headline-md">Ícono y color identificatorio</h2>
              <div className="flex items-center gap-gutter-md p-gutter-md rounded-lg border border-light-outline dark:border-dark-outline bg-light-surface-subtle dark:bg-dark-surface">
                <div
                  className="w-12 h-12 rounded-lg flex items-center justify-center text-white"
                  style={{ backgroundColor: color }}
                >
                  <MinistryIcon icon={icon} className="w-6 h-6" />
                </div>
                <div>
                  <p className="font-title text-title-md">{name || 'Nuevo ministerio'}</p>
                  <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                    Vista previa de insignia institucional
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Ícono</span>
                <div className="grid grid-cols-4 sm:grid-cols-8 gap-gutter-xs">
                  {ICON_OPTIONS.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setIcon(opt.key)}
                      className={`p-gutter-sm rounded-lg border flex flex-col items-center gap-1 text-label-sm ${
                        icon === opt.key
                          ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container'
                          : 'border-light-outline dark:border-dark-outline'
                      }`}
                    >
                      <MinistryIcon icon={opt.key} className="w-4 h-4" />
                      <span className="truncate w-full text-center">{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md">Color</span>
                <div className="flex flex-wrap gap-gutter-sm">
                  {COLOR_OPTIONS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      aria-label={`Color ${c}`}
                      className={`w-9 h-9 rounded-lg border-2 flex items-center justify-center text-white ${
                        color === c ? 'border-negro-institucional dark:border-white' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c }}
                    >
                      {color === c && <Check className="w-4 h-4" />}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <h2 className="font-headline text-headline-md">Plantilla inicial (opcional y editable)</h2>
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                Elige una plantilla sugerida o parte completamente desde cero. En el siguiente paso podrás editar cualquier subárea, equipo o función.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                {MINISTRY_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.key}
                    type="button"
                    onClick={() => applyTemplate(tpl.key)}
                    className={`p-gutter-md rounded-xl border text-left flex items-start gap-gutter-sm transition-colors ${
                      selectedTemplateKey === tpl.key
                        ? 'border-light-primary bg-light-primary-container/30 dark:bg-dark-primary-container/30'
                        : 'border-light-outline dark:border-dark-outline hover:border-light-outline-strong'
                    }`}
                  >
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: tpl.color }}
                    >
                      <MinistryIcon icon={tpl.icon} className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="font-title text-title-md">{tpl.name}</p>
                      <p className="text-label-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                        {tpl.description}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <h2 className="font-headline text-headline-md">
                Subáreas (opcional), Equipos (opcional) y Funciones
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
                {/* Subáreas */}
                <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-gutter-sm">
                  <span className="font-title text-title-md">Subáreas (opcional)</span>
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={newArea}
                      onChange={(e) => setNewArea(e.target.value)}
                      placeholder="Ej. Banda..."
                      className="flex-1 min-w-0 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newArea.trim()) return;
                        setAreas((prev) => [...prev, newArea.trim()]);
                        setNewArea('');
                      }}
                      className="px-gutter-sm py-1 rounded border border-light-outline-strong text-label-sm"
                    >
                      +
                    </button>
                  </div>
                  {areas.map((a, i) => (
                    <div key={`${a}-${i}`} className="flex items-center justify-between text-body-md bg-light-surface-subtle dark:bg-dark-surface px-gutter-xs py-1 rounded">
                      <span>{a}</span>
                      <button
                        type="button"
                        onClick={() => setAreas((prev) => prev.filter((_, idx) => idx !== i))}
                        aria-label="Quitar subárea"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-light-on-surface-muted" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Equipos */}
                <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-gutter-sm">
                  <span className="font-title text-title-md">Equipos (opcional)</span>
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={newTeam}
                      onChange={(e) => setNewTeam(e.target.value)}
                      placeholder="Ej. Equipo A..."
                      className="flex-1 min-w-0 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newTeam.trim()) return;
                        setTeams((prev) => [...prev, newTeam.trim()]);
                        setNewTeam('');
                      }}
                      className="px-gutter-sm py-1 rounded border border-light-outline-strong text-label-sm"
                    >
                      +
                    </button>
                  </div>
                  {teams.map((t, i) => (
                    <div key={`${t}-${i}`} className="flex items-center justify-between text-body-md bg-light-surface-subtle dark:bg-dark-surface px-gutter-xs py-1 rounded">
                      <span>{t}</span>
                      <button
                        type="button"
                        onClick={() => setTeams((prev) => prev.filter((_, idx) => idx !== i))}
                        aria-label="Quitar equipo"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-light-on-surface-muted" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Funciones */}
                <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-sm flex flex-col gap-gutter-sm">
                  <span className="font-title text-title-md">Funciones de servicio</span>
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={newRoleName}
                      onChange={(e) => setNewRoleName(e.target.value)}
                      placeholder="Ej. Fotografía..."
                      className="flex-1 min-w-0 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-gutter-xs py-1 text-body-md"
                    />
                    <input
                      type="number"
                      min={0}
                      max={240}
                      value={newRoleArrival}
                      onChange={(e) => setNewRoleArrival(Number(e.target.value))}
                      title="Minutos de llegada antes del evento"
                      className="w-14 rounded border border-light-outline-strong dark:border-dark-outline-strong bg-light-surface dark:bg-dark-surface px-1 py-1 text-body-md tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newRoleName.trim()) return;
                        setRoles((prev) => [
                          ...prev,
                          { name: newRoleName.trim(), arrivalMinutes: newRoleArrival || 60 },
                        ]);
                        setNewRoleName('');
                      }}
                      className="px-gutter-sm py-1 rounded bg-light-primary text-light-on-primary text-label-sm"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {roles.map((r, i) => (
                    <div key={`${r.name}-${i}`} className="flex items-center justify-between text-body-md bg-light-surface-subtle dark:bg-dark-surface px-gutter-xs py-1 rounded">
                      <span className="truncate">
                        {r.name} <span className="text-label-sm text-light-on-surface-muted">(-{r.arrivalMinutes}m)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setRoles((prev) => prev.filter((_, idx) => idx !== i))}
                        aria-label="Quitar función"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-light-on-surface-muted" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {step === 5 && (
            <>
              <h2 className="font-headline text-headline-md">Asignar líderes de ministerio</h2>
              <p className="text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted">
                Selecciona uno o más líderes iniciales (puedes modificarlo después en detalle o permisos).
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-xs max-h-72 overflow-y-auto pr-1">
                {activeProfiles.map((p) => {
                  const checked = leaderIds.includes(p.id);
                  return (
                    <label
                      key={p.id}
                      className={`p-gutter-sm rounded-lg border flex items-center justify-between cursor-pointer ${
                        checked
                          ? 'border-light-primary bg-light-primary-container/30 dark:bg-dark-primary-container/30'
                          : 'border-light-outline dark:border-dark-outline'
                      }`}
                    >
                      <div>
                        <span className="font-title text-title-md block">{p.full_name}</span>
                        <span className="text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">
                          {p.email}
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setLeaderIds((prev) =>
                            checked ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                          )
                        }
                        className="rounded text-light-primary"
                      />
                    </label>
                  );
                })}
              </div>
            </>
          )}

          {step === 6 && (
            <>
              <h2 className="font-headline text-headline-md">Revisión final</h2>
              <div className="rounded-lg border border-light-outline dark:border-dark-outline p-gutter-md flex flex-col gap-gutter-sm">
                <div className="flex items-center gap-gutter-sm">
                  <div
                    className="w-10 h-10 rounded-lg flex items-center justify-center text-white"
                    style={{ backgroundColor: color }}
                  >
                    <MinistryIcon icon={icon} className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-title text-title-lg">{name || '(Sin nombre)'}</h3>
                    <p className="text-body-md text-light-on-surface-muted">{description || 'Sin descripción'}</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm pt-gutter-sm border-t border-light-outline dark:border-dark-outline text-body-md">
                  <div>
                    <span className="text-label-sm text-light-on-surface-muted block">Subáreas</span>
                    <strong>{areas.length}</strong>
                  </div>
                  <div>
                    <span className="text-label-sm text-light-on-surface-muted block">Equipos</span>
                    <strong>{teams.length}</strong>
                  </div>
                  <div>
                    <span className="text-label-sm text-light-on-surface-muted block">Funciones</span>
                    <strong>{roles.length}</strong>
                  </div>
                  <div>
                    <span className="text-label-sm text-light-on-surface-muted block">Líderes</span>
                    <strong>{leaderIds.length}</strong>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Navegación del wizard */}
          <div className="flex items-center justify-between pt-gutter-md border-t border-light-outline dark:border-dark-outline">
            <button
              type="button"
              disabled={step === 1}
              onClick={() => setStep((s) => Math.max(1, s - 1))}
              className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded border border-light-outline-strong dark:border-dark-outline-strong font-label text-label-md disabled:opacity-40"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Anterior</span>
            </button>

            {step < 6 ? (
              <button
                type="button"
                onClick={() => {
                  if (step === 1 && !name.trim()) {
                    showToast('Ingresa un nombre para el ministerio.', 'error');
                    return;
                  }
                  setStep((s) => Math.min(6, s + 1));
                }}
                className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
              >
                <span>Siguiente</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCreate}
                className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
              >
                <Check className="w-4 h-4" />
                <span>Crear ministerio</span>
              </button>
            )}
          </div>
        </section>
      </div>
    </AppShell>
  );
};
