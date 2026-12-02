# Viña Connect — Plataforma de Gestión y Planificación de Ministerios

**Viña Connect** es la plataforma web interna (PWA) de coordinación de ministerios, equipos, eventos, turnos, disponibilidad y reemplazos para la **Iglesia Viña Los Ángeles, Chile**.

Transforma el sistema de diseño importado desde Google Stitch (`vi_a_connect_sistema_de_dise_o.md` y las 27 pantallas HTML de referencia en la raíz) en una aplicación SPA modular en React + TypeScript preparada para operar inicialmente en **Modo Demostración** (`localStorage` versionado) y conectarse posteriormente a **Supabase (PostgreSQL + Auth + RLS)**, **Resend** y **Google Calendar API**.

---

## Requisitos previos

- **Node.js** >= 20
- **npm** >= 10

---

## Instalación

```bash
npm install
```

### Variables de entorno

Copia `.env.example` a `.env` si deseas ajustar el modo de ejecución:

```env
VITE_APP_MODE=demo
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
```

> **Importante:** Las variables con prefijo `VITE_` son públicas en el navegador. Nunca almacenes claves `service_role`, secretos SMTP ni llaves privadas de Resend en el frontend. Si configuras `VITE_APP_MODE=supabase` sin `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` válidos, la aplicación mostrará un error explícito de configuración sin volver silenciosamente al modo demo.

---

## Scripts disponibles

| Comando | Descripción |
| --- | --- |
| `npm run dev` | Inicia el servidor de desarrollo Vite en `http://localhost:3000`. |
| `npm run build` | Ejecuta `tsc --noEmit` (verificación estricta de TypeScript) y compila el bundle estático en `dist/` junto al Service Worker PWA. |
| `npm run preview` | Sirve localmente la compilación de producción en el puerto `3000`. |
| `npm run lint` | Ejecuta validación de tipos TypeScript (`tsc --noEmit`). |
| `npm test` | Ejecuta la suite de pruebas unitarias con **Vitest** (`vitest run`). |

---

## Modo Demostración y Perfiles de Prueba

En `VITE_APP_MODE=demo`, la aplicación persiste su estado en `localStorage` bajo una clave versionada (`vina_connect_demo_db_v1`) y permite iniciar sesión sin contraseñas reales mediante **6 perfiles de prueba**:

1. **Andrés Sánchez** (`Administrador general`): control total de ministerios, eventos, usuarios, permisos y configuración.
2. **Camila Riquelme** (`Líder de ministerio`): líder de *Adoración* y servidora en *Comunicaciones*.
3. **Diego Morales** (`Jefe de equipo`): jefe del equipo *Audiovisual* en *Producción técnica* (prepara borradores; no publica sin delegación explícita `can_publish`).
4. **Matías Fuentes** (`Servidor`): *Guitarra* en *Adoración* y *Data* en *Producción técnica*.
5. **Constanza Garrido** (`Pendiente de validación`): cuenta recién registrada sin acceso al calendario interno hasta aprobación administrativa.
6. **Valentina Rojas** (`Líder y servidor multifuncional`): líder de *Comunicaciones* y servidora en *Producción técnica*.

Además, desde **Administración -> Configuración general** (o el selector en `/login`), es posible:
- **Restablecer datos de demostración** (4 ministerios, 25 perfiles incluyendo >= 20 servidores, eventos de diciembre 2026 a las 09:30 y 12:30, borradores, conflictos de ejemplo, indisponibilidades y reemplazos).
- **Probar organización en cero ministerios** (`0` ministerios y `0` eventos) para validar el flujo completo desde cero.

---

## Zona Horaria, Formato y PWA

- **Zona horaria institucional:** `America/Santiago` usando `date-fns` + `date-fns-tz` (sin desplazamientos UTC fijos; soporta cambios automáticos entre horario de verano UTC-3 e invierno UTC-4).
- **Formato:** Español de Chile (`es-CL`) y reloj de 24 horas (`HH:mm`).
- **PWA:** Configurada mediante `vite-plugin-pwa` con manifest instalable (`Viña Connect`), iconos dedicados en `/public/` y caché exclusiva para el shell estático (sin cachear datos personales ni habilitar edición offline sin resolución de conflictos).
- **Despliegue estático:** Compila en `dist/` como aplicación estática compatible con Cloudflare Pages o Cloudflare Workers con Static Assets, sin requerir servidor Node.js permanente ni llamadas a APIs de IA.