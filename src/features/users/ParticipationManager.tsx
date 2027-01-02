import { interfaceMessage } from '../../lib/interfaceMessage';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { UserPlus, X } from 'lucide-react';
import { useSupabaseMinistries } from '../../hooks/useSupabaseMinistries';
import { useToast } from '../../contexts/ToastContext';
import { getSupabaseClient } from '../../lib/supabaseClient';
import { participationEntries, toggleParticipation } from '../../services/participation';
import { translateSupabaseMinistryError } from '../../services/supabase/supabaseMinistriesService';
import type { SupabaseAdminUserRecord } from '../../services/supabase/supabaseUsersService';

type Props = { user: SupabaseAdminUserRecord };
const primary =
  'inline-flex items-center justify-center gap-2 rounded bg-light-primary text-light-on-primary px-4 py-2 font-label text-label-md disabled:opacity-50';
const secondary =
  'rounded border border-light-outline-strong dark:border-dark-outline-strong px-3 py-2 text-label-md disabled:opacity-50';

export function ParticipationManager({ user }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={primary} onClick={() => setOpen(true)}>
        <UserPlus size={17} /> Gestionar participación
      </button>
      {open && <ParticipationDialog user={user} close={() => setOpen(false)} />}
    </>
  );
}

function ParticipationDialog({ user, close }: Props & { close: () => void }) {
  const data = useSupabaseMinistries();
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!data.isFetching && !data.isLoading && !data.error) setReady(true);
  }, [data.isFetching, data.isLoading, data.error]);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="participation-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      className="m-auto w-[94vw] max-w-xl max-h-[90dvh] rounded-2xl p-0 bg-light-surface text-light-on-surface dark:bg-dark-surface dark:text-dark-on-surface backdrop:bg-black/50"
    >
      <div className="flex flex-col max-h-[89dvh]">
        <header className="flex justify-between items-start gap-3 p-5 border-b border-light-outline dark:border-dark-outline">
          <div className="min-w-0">
            <h2 id="participation-title" className="font-title text-title-lg">
              Gestionar participación
            </h2>
            <p className="text-body-md break-words">
              {user.fullName || 'Usuario sin nombre'} · {user.email}
            </p>
          </div>
          <button type="button" aria-label="Cerrar" className="p-1" disabled={busy} onClick={close}>
            <X size={20} />
          </button>
        </header>
        {!data.enabled || data.error ? (
          <p className="p-5" role="alert">
            No se pudo consultar la participación. Vuelve a abrir esta ventana.
          </p>
        ) : !ready ? (
          <p className="p-5">Cargando ministerios…</p>
        ) : (
          <Editor data={data} user={user} close={close} busy={busy} setBusy={setBusy} />
        )}
      </div>
    </dialog>
  );
}

function Editor({
  data,
  user,
  close,
  busy,
  setBusy,
}: Props & {
  data: ReturnType<typeof useSupabaseMinistries>;
  close: () => void;
  busy: boolean;
  setBusy: (value: boolean) => void;
}) {
  const qc = useQueryClient();
  const { showToast } = useToast();
  const [rows] = useState(() => participationEntries(data, user.userId));
  const [selected, setSelected] = useState(
    () => new Set(rows.filter((r) => r.initial).map((r) => r.key)),
  );
  const ministries = data.ministries.filter((m) => m.status === 'active');
  const [scope, setScope] = useState(ministries[0]?.id ?? '');
  const [review, setReview] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const changes = rows.filter((r) => selected.has(r.key) !== r.initial);
  const visible = rows.filter((r) => r.ministry === scope);
  const pending = data.joinRequests.some(
    (j) => j.ministry_id === scope && j.user_id === user.userId && j.status === 'pending',
  );
  async function save() {
    if (!changes.length || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const { error: rpcError } = await getSupabaseClient().rpc('vc_admin_participation', {
        p_user_id: user.userId,
        p_changes: changes.map(({ kind, id, ministry, key }) => ({
          kind,
          id,
          ministry,
          enabled: selected.has(key),
        })),
      });
      if (rpcError) throw new Error(translateSupabaseMinistryError(rpcError.message));
      await Promise.allSettled([
        data.invalidateMinistries({ includePermissionsAndUsers: true }),
        ...[
          'supabase-planning',
          'supabase-leader-ops',
          'supabase-replacements',
          'supabase-events',
          'supabase-event-detail',
          'supabase-my-calendar',
        ].map((k) => qc.invalidateQueries({ queryKey: [k] })),
      ]);
      showToast('Participación actualizada.', 'success');
      close();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'No se pudo confirmar el guardado. Revisa la participación antes de reintentar.',
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  if (!ministries.length) return <p className="p-5">No hay ministerios activos.</p>;
  return (
    <>
      {!review && (
        <div className="px-5 pt-4">
          <label className="block font-label text-label-md">
            Ministerio
            <select
              className="block mt-1 w-full rounded-lg border bg-light-surface dark:bg-dark-surface px-3 py-2"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            >
              {ministries.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {changes.some((r) => r.ministry === m.id) ? ' · Modificado' : ''}
                </option>
              ))}
            </select>
          </label>
          <p className="mt-2 text-body-sm">
            Puedes elegir varios ministerios. Al marcar un liderazgo o función se incluyen las membresías
            necesarias.
          </p>
          {pending && (
            <p className="text-body-sm font-medium">
              Al incorporarlo se aprobará su solicitud pendiente.
            </p>
          )}
        </div>
      )}
      <div className="overflow-y-auto px-5 py-3 text-body-md" key={review ? 'review' : scope}>
        {review ? (
          <>
            <h3 className="font-title">Confirma los cambios para {user.fullName || user.email}</h3>
            {changes.some(
              (r) => !selected.has(r.key) && ['member', 'area', 'team'].includes(r.kind),
            ) && (
              <p className="my-2 text-body-sm">
                Al retirar una membresía también se retiran los permisos y funciones que dependen de
                ella. Se conserva el historial.
              </p>
            )}
            {ministries
              .filter((m) => changes.some((c) => c.ministry === m.id))
              .map((m) => (
                <section key={m.id} className="mt-4">
                  <h4 className="font-bold">{m.name}</h4>
                  {changes
                    .filter((c) => c.ministry === m.id)
                    .map((r) => (
                      <p key={r.key} className="py-1">
                        <strong
                          className={
                            selected.has(r.key)
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-red-700 dark:text-red-300'
                          }
                        >
                          {selected.has(r.key) ? 'Agregar' : 'Retirar'}
                        </strong>{' '}
                        · {r.group} · {r.label}
                      </p>
                    ))}
                </section>
              ))}
          </>
        ) : (
          visible.map((r, i) => (
            <div key={r.key}>
              {visible[i - 1]?.group !== r.group && (
                <h3 className="mt-3 border-b pb-1 font-semibold">{r.group}</h3>
              )}
              <label className="flex items-center gap-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="w-4 h-4 shrink-0 accent-[#b65c23]"
                  checked={selected.has(r.key)}
                  onChange={(e) =>
                    setSelected(toggleParticipation(rows, selected, r.key, e.target.checked))
                  }
                />
                <span>{r.label}</span>
                {selected.has(r.key) !== r.initial && (
                  <small className="ml-auto">{selected.has(r.key) ? 'Agregar' : 'Retirar'}</small>
                )}
              </label>
            </div>
          ))
        )}
      </div>
      {error && (
        <p role="alert" className="px-5 py-2 text-red-700 dark:text-red-300">
          {interfaceMessage(error)}
        </p>
      )}
      <footer className="flex flex-wrap gap-2 justify-end p-4 border-t border-light-outline dark:border-dark-outline">
        <button
          type="button"
          className={secondary}
          disabled={busy}
          onClick={() => (review ? setReview(false) : close())}
        >
          {review ? 'Volver' : 'Cancelar'}
        </button>
        <button
          type="button"
          className={primary}
          disabled={busy || !changes.length || data.isFetching}
          onClick={() => (review ? void save() : setReview(true))}
        >
          {busy ? 'Guardando…' : review ? 'Guardar cambios' : 'Revisar cambios (' + changes.length + ')'}
        </button>
      </footer>
    </>
  );
}
