# Matriz de Permisos y Seguridad de Viña Connect

## 1. Modelo de Autorización Acumulable por Ámbito

Viña Connect no utiliza un único campo global de rol como fuente exclusiva de permisos. Cada persona posee registros acumulables en `permission_assignments`, asociados opcionalmente a un `ministry_id` o `team_id`:

- **`superadmin`**: Control total a nivel de organización (incluye administración general).
- **`general_admin`**: Gestión completa de organización, ministerios, eventos, usuarios, validaciones, permisos y configuración.
- **`ministry_leader`** *(ámbito `ministry_id`)*: Gestión exclusiva del ministerio asignado (subáreas, equipos, funciones, servidores, solicitudes, planificación, publicación y reemplazos).
- **`team_leader`** *(ámbito `ministry_id` + `team_id`)*: Coordinación operativa de su equipo; prepara asignaciones en borrador pero **no puede publicar** salvo que tenga delegación explícita `can_publish = true`.
- **`server`**: Acceso estándar de miembro validado a sus turnos, calendario general publicado, disponibilidad, reemplazos y solicitudes de incorporación.

> Una misma persona puede ser simultáneamente **Líder de ministerio** en *Comunicaciones* y **Servidor** en *Producción técnica* (como el perfil de demostración de Valentina Rojas o Camila Riquelme), manteniendo estrictamente separados los permisos de administración por ministerio.

---

## 2. Funciones Centralizadas (`src/services/permissions.ts`)

| Función | Regla Evaluada |
| --- | --- |
| `isSuperAdmin(profile, permissions)` | Cuenta `active` + rol `superadmin`. |
| `isGeneralAdmin(profile, permissions)` | Cuenta `active` + rol `superadmin` o `general_admin`. |
| `canManageOrganization(profile, permissions)` | Equivalente a `isGeneralAdmin`. |
| `canCreateMinistry(profile, permissions)` | Exclusivo de `superadmin` y `general_admin`. |
| `canManageMinistry(profile, permissions, ministryId)` | `isGeneralAdmin` o `ministry_leader` del `ministryId` específico. |
| `canManageTeam(profile, permissions, ministryId, teamId)` | `canManageMinistry` o `team_leader` asignado al `teamId` dentro de `ministryId`. |
| `canCreateEvent(profile, permissions)` | Exclusivo de `superadmin` y `general_admin`. |
| `canAssignServer(profile, permissions, ministryId, teamId)` | `canManageMinistry` o `team_leader` dentro del ámbito correspondiente. |
| `canPublishPlanning(profile, permissions, ministryId, teamId)` | `canManageMinistry` o `team_leader` con bandera explícita `can_publish === true`. |
| `canViewChurchCalendar(profile)` | Requiere únicamente `account_status === 'active'` (cuenta validada). |
| `canManageUsers(profile, permissions)` | Exclusivo de `superadmin` y `general_admin`. |
| `canApproveReplacement(profile, permissions, ministryId)` | Equivalente a `canManageMinistry`. |

---

## 3. Matriz de Capacidades por Perfil

| Acción / Módulo | Pendiente / Suspendido | Servidor | Jefe de Equipo | Líder de Ministerio | Admin General / Superadmin |
| --- | :---: | :---: | :---: | :---: | :---: |
| Pantalla de estado (`/pending-validation`, `/suspended`) | Sí | — | — | — | — |
| Ver inicio personal (`/inicio`), mis turnos (`/mi-calendario`) | No | Sí | Sí | Sí | Sí |
| Confirmar / rechazar turnos propios | No | Sí | Sí | Sí | Sí |
| Ver calendario general publicado (`/calendario`) | No | Sí | Sí | Sí | Sí |
| Registrar indisponibilidad (`/disponibilidad`) | No | Sí | Sí | Sí | Sí |
| Proponer / solicitar reemplazo (`/reemplazos`) | No | Sí | Sí | Sí | Sí |
| Solicitar unirse a un ministerio | No | Sí | Sí | Sí | Sí |
| Gestionar subáreas, equipos, funciones y servidores del ministerio propio | No | No | Solo equipo propio | Sí (su ministerio) | Sí (todos) |
| Preparar borradores en planificador (`/planificacion`) | No | No | Sí (su ámbito) | Sí (su ministerio) | Sí (todos) |
| Publicar planificaciones | No | No | Solo con `can_publish` | Sí (su ministerio) | Sí (todos) |
| Aprobar solicitudes de unión y reemplazos | No | No | No | Sí (su ministerio) | Sí (todos) |
| Crear / archivar ministerios (`/ministerios/nuevo`) | No | No | No | No | Sí |
| Crear / cancelar eventos y series recurrentes (`/eventos/nuevo`, `/eventos/recurrentes`) | No | No | No | No | Sí |
| Validar o suspender cuentas (`/admin/validaciones`, `/admin/usuarios`) | No | No | No | No | Sí |
| Delegar permisos / configurar organización / ver auditoría | No | No | No | No | Sí |

---

## 4. Políticas Row Level Security (RLS) Requeridas en Supabase

Las protecciones del frontend (`RouteGuards.tsx` y `permissions.ts`) son una capa de experiencia de usuario. Al migrar a Supabase deberán implementarse políticas RLS reales sobre todas las tablas, destacando:

1. **Aislamiento de cuentas no validadas:** Toda política `SELECT` sobre tablas internas (`events`, `ministries`, `assignments`, `ministry_memberships`) debe exigir `EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid() AND p.account_status = 'active')`.
2. **Ocultamiento de borradores:** Los usuarios sin permiso de planificación sobre `(assignment.ministry_id, assignment.team_id)` solo pueden leer filas donde `is_draft = false` (o mediante vista/proyección del `published_snapshot`).
3. **Privacidad de datos sensibles:**
   - Un servidor común no debe consultar `email`, `phone` ni `availabilities` privadas de otros miembros mediante `SELECT *`. Se debe exponer una vista pública segura para el calendario general con únicamente `id`, `full_name` y `avatar_url`.
   - `availabilities`: lectura/escritura por `profile_id = auth.uid()`; para planificación, usar una función `SECURITY DEFINER` que devuelva solo disponibilidad booleana (`is_available`) sin exponer detalles ni motivos.
4. **Prevención de escalamiento de privilegios:**
   - Prohibido `UPDATE` sobre `profiles.account_status` para usuarios normales (solo `is_general_admin(auth.uid())`).
   - Prohibido `INSERT/UPDATE/DELETE` sobre `permission_assignments` salvo `is_general_admin(auth.uid())`, impidiendo que un administrador no superadmin modifique o degrade a un `superadmin`.
5. **Integridad de confirmaciones:** En `assignments`, un servidor puede actualizar únicamente su propio turno (`profile_id = auth.uid()`) limitado a `confirmation_status` (`confirmed`/`rejected`) verificando la versión actual.
6. **Auditoría inmutable:** `audit_logs` solo permite `INSERT` desde triggers/funciones de servidor y `SELECT` exclusivo para administradores generales.
