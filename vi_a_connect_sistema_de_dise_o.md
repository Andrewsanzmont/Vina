---
name: "Viña Connect — Sistema de Diseño"
description: "Sistema de diseño minimalista, ordenado y escalable para la coordinación de ministerios, servidores y turnos de la Iglesia Viña Los Ángeles, Chile."
---

## Overview

**Viña Connect** («Conectados para servir») es una plataforma web interna de gestión y planificación de ministerios para la Iglesia Viña Los Ángeles, Chile. Su personalidad visual combina la simplicidad editorial de **Notion**, la claridad temporal de **Google Calendar** y la precisión funcional de **Linear**.

El diseño prioriza la legibilidad, el orden estructural, la revelación progresiva de la información y la accesibilidad para personas con distintos niveles de experiencia tecnológica. Se evitan los gradientes decorativos, las ilustraciones infantiles, los adornos religiosos y la sobrecarga de indicadores.

- **Apariencia:** Soporte nativo para modo claro (predeterminado), modo oscuro y automático según el dispositivo.
- **Idioma y formato:** Español de Chile, horario de 24 horas (`09:30`, `12:30`), zona horaria `America/Santiago`.
- **Logotipo:** Espacio reservado en barra lateral y cabecera de autenticación para el isotipo oficial de la Iglesia Viña Los Ángeles.

## Colors

La paleta parte de los colores institucionales de la Iglesia Viña Los Ángeles: **Negro (`#202020`)**, **Gris oscuro (`#52525B`)**, **Naranja institucional (`#DC8541`)**, **Gris claro (`#F4F4F5`)** y **Blanco (`#FFFFFF`)**.

El naranja institucional (`#DC8541`) se reserva para acciones principales, estados activos y acentos de identidad. Los colores semánticos comunican estado exclusivamente: verde para confirmaciones, ámbar para advertencias y rojo para conflictos bloqueantes o errores. Todos los pares `on-<role>` cumplen contraste WCAG AA (≥ 4.5:1).

```yaml
colors:
  negro-institucional: "#202020"
  gris-oscuro: "#52525B"
  naranja-institucional: "#DC8541"
  gris-claro: "#F4F4F5"
  blanco: "#FFFFFF"
  light:
    surface: "#FFFFFF"
    surface-subtle: "#F4F4F5"
    surface-elevated: "#FFFFFF"
    on-surface: "#202020"
    on-surface-muted: "#52525B"
    outline: "#E4E4E7"
    outline-strong: "#D4D4D8"
    primary: "#DC8541"
    on-primary: "#202020"
    primary-container: "#FFEDE4"
    on-primary-container: "#4F2500"
    secondary: "#202020"
    on-secondary: "#FFFFFF"
    success: "#15803D"
    on-success: "#FFFFFF"
    success-container: "#DCFCE7"
    on-success-container: "#14532D"
    warning: "#B45309"
    on-warning: "#FFFFFF"
    warning-container: "#FEF3C7"
    on-warning-container: "#78350F"
    error: "#DC2626"
    on-error: "#FFFFFF"
    error-container: "#FEE2E2"
    on-error-container: "#7F1D1D"
  dark:
    surface: "#141415"
    surface-subtle: "#1C1C1E"
    surface-elevated: "#242427"
    on-surface: "#F4F4F5"
    on-surface-muted: "#A1A1AA"
    outline: "#2E2E32"
    outline-strong: "#3F3F46"
    primary: "#DC8541"
    on-primary: "#202020"
    primary-container: "#4F2500"
    on-primary-container: "#FFDCC5"
    secondary: "#F4F4F5"
    on-secondary: "#202020"
    success: "#22C55E"
    on-success: "#052E16"
    success-container: "#14532D"
    on-success-container: "#DCFCE7"
    warning: "#F59E0B"
    on-warning: "#2F1500"
    warning-container: "#78350F"
    on-warning-container: "#FEF3C7"
    error: "#EF4444"
    on-error: "#3C0909"
    error-container: "#7F1D1D"
    on-error-container: "#FEE2E2"
```

## Typography

Se utiliza **Inter** como única familia tipográfica en toda la plataforma, aprovechando sus pesos (`400`, `500`, `600`, `700`) y `tabular-nums` para horarios, fechas y contadores de turnos. La iconografía utiliza exclusivamente **Lucide Icons** con trazo uniforme (`1.75px`).

Icons: Lucide Icons

```yaml
typography:
  display-lg:
    fontFamily: "Inter"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.3px
  headline-lg:
    fontFamily: "Inter"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.3px
  headline-md:
    fontFamily: "Inter"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.2px
  title-lg:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.1px
  title-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
```

## Layout & Spacing

La estructura responde a una escala base de **4px / 8px**. En escritorio (`1280px` y `1440px`) se emplea una barra lateral izquierda colapsable (`240px` expandida, `64px` contraída) junto a un área principal fluida con ancho máximo legible (`1280px`) para tablas y matrices de planificación. En tablet (`768px`) la barra lateral se colapsa automáticamente; en teléfonos (`360px` y `390px`) se reemplaza por una barra de navegación inferior fija con un máximo de 5 opciones y cabecera superior compacta.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 40px
  page-margin: 24px
```

## Elevation & Depth

La jerarquía visual se construye mediante **superficies tonales y bordes sutiles de 1px** (`outline`) inspirados en Linear y Notion. Las tarjetas descansan sobre el fondo con borde limpio y sin sombras pesadas; únicamente los menús contextuales, modales y paneles laterales flotantes utilizan una sombra ambiental discreta (`0 4px 16px rgba(32, 32, 32, 0.08)`). Nunca se utiliza desenfoque de vidrio (`backdrop-blur`) ni bordes gruesos decorativos.

## Shapes

Bordes moderadamente redondeados que transmiten precisión técnica y calidez humana sin perder sobriedad.

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 10px
  lg: 12px
  xl: 16px
  full: 9999px
```

## Motion & Micro-interaction

Transiciones rápidas y funcionales. Los cambios de estado en botones, pestañas y celdas de planificación ocurren en `120ms` (`ease-out`). La apertura de paneles laterales y hojas inferiores (`bottom sheet`) toma `220ms` con desaceleración suave. Se respeta estrictamente `prefers-reduced-motion` y nunca se animan propiedades de geometría.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tono:** Cercano, claro, respetuoso y directo en español de Chile (tuteo amable o trato neutro según contexto: «Confirmar turno», «No podré asistir», «Tu próximo servicio»).
- **Mayúsculas:** Tipo oración (*Sentence case*) en títulos, botones, pestañas y etiquetas.
- **Terminología:** Usar consistentemente *Ministerio*, *Subárea*, *Equipo*, *Función*, *Servidor*, *Líder*, *Reunión*, *Turno* y *Reemplazo*.
- **Acciones:** Verbos específicos orientados a resultado («Confirmar turno», «Solicitar reemplazo», «Publicar planificación»).
- **Estados vacíos y errores:** Mensajes breves sin tecnicismos ni jerga de sistema, indicando siempre el siguiente paso posible.
- **Fechas y horas:** Formato 24 horas (`09:30`, `12:30`), fechas legibles (`Domingo 6 de diciembre`) y zona horaria `America/Santiago`.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
