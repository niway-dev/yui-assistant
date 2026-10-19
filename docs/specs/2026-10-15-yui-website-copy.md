# Yui website — page copy and placement

> **Home superseded (2026-10-18).** Home's copy and section order now follow the Claude Design file
> "Web 1 Home v2" and the pricing spec ([2026-10-18-yui-pricing-design.md](2026-10-18-yui-pricing-design.md));
> see the [archived "Public site: Home v2, pricing and the askyui.app domain" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#public-site-home-v2-pricing-and-the-askyuiapp-domain-2026-10-18). The Features
> page copy below still applies.

> **Shipped (checked 2026-10-16).** The Home and Features pages built from this copy are live in
> `apps/web-hono` (`src/routes/en.tsx`, `es.tsx`, `en_.features.tsx`, `es_.features.tsx`,
> `features.tsx`; [archived "Public site: focused Home and a Features page" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#public-site-focused-home-and-a-features-page-2026-10-15)). The status
> line below ("proposed copy... not published") is stale; the copy in the routes may have drifted
> from this document since.

**Date:** 2026-10-15  
**Status:** proposed copy, ready for implementation review; not published.  
**Companion:** [Implementation brief](2026-10-15-yui-website-implementation-brief.md).

## How to use this document

This is the complete proposed content for two pages: Home and Features, in English and Spanish. Section IDs match the implementation brief. Instructions are English; ES cells are localized public copy. Text in backticks outside copy cells denotes identifiers or destinations, not visible text.

Use the exact visible copy below as the starting point. Do not silently invent claims, extra sections, testimonials or feature names. All mock conversations and answers below are fictional illustrative examples, not evidence of model quality. Keep their visible label.

### Placement notation

- Desktop: centered shared content width. “Left/right” describes columns inside that width.
- Mobile: stack in the listed reading order unless a section states otherwise.
- An eyebrow sits immediately above its heading. Supporting text sits below the heading. Actions follow supporting text.
- A card contains its title above its body; any condition is visible below the body, not hidden in a tooltip.
- Use one H1 per page. Main sections use H2; cards and scenario headings use H3. Section IDs are the same across locales.

## Shared destinations and CTA states

`HOME` means `/en` or `/es`. `FEATURES` means `/en/features` or `/es/features`. Resolve them from the current locale; do not point Spanish users to English sections.

| Context                   | Current safe state: no verified download                                 | Verified release state                                               |
| ------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Nav and Home hero primary | EN: See how Yui works / ES: Ver cómo funciona → `HOME#use-cases`         | EN: Download for Mac / ES: Descargar para Mac → verified release URL |
| Home hero secondary       | EN: Explore all features / ES: Explorar todas las funciones → `FEATURES` | Same                                                                 |
| Closing section           | Use the no-download copy in H6/F9                                        | Use the release copy in H6/F9                                        |

Choose one site-wide state; never mix download labels with placeholder links. The Features hero uses its category anchor as the primary action in either state.

## G0 — Shared navigation

**Position:** top of both pages. Desktop: brand left, navigation center, language and CTA right. Mobile: compact brand/locale/action row and an accessible menu for the remaining links. Keep focus visible. No autoplay or animated nav.

| Element                   | EN                | ES               | Destination / behavior     |
| ------------------------- | ----------------- | ---------------- | -------------------------- |
| Brand                     | Yui               | Yui              | `HOME`                     |
| Home link                 | Home              | Inicio           | `HOME`                     |
| Scenario link             | Use cases         | Casos de uso     | `HOME#use-cases`           |
| Catalog link              | Features          | Funciones        | `FEATURES`                 |
| Processing link           | Your data         | Tus datos        | `FEATURES#models-and-data` |
| Language control          | ES                | EN               | Other locale, same page    |
| Language accessible label | Switch to Spanish | Cambiar a inglés | Other locale, same page    |
| Mobile menu open label    | Open menu         | Abrir menú       | Toggle navigation          |
| Mobile menu close label   | Close menu        | Cerrar menú      | Toggle navigation          |
| Skip link                 | Skip to content   | Ir al contenido  | `#main-content`            |

Primary CTA: use the shared state table. Home's nav is H0 in the brief; Features reuses the same component.

# Page 1 — Home

**Routes:** `/`, `/en`, `/es`.  
**Reading order:** G0 → H1 → H2 → H3 → H4 → H5 → H6 → G1.

## Home metadata

| Field       | EN                                                                                                                                                         | ES                                                                                                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Title       | Yui — AI help for calls and your screen                                                                                                                    | Yui — Ayuda con IA para tus llamadas y tu pantalla                                                                                                                 |
| Description | Get help answering questions, understanding your screen and recapping conversations. Yui brings AI assistance to your desktop, with your notes as context. | Recibe ayuda para responder preguntas, entender tu pantalla y resumir conversaciones. Yui lleva la asistencia con IA a tu escritorio, con tus notas como contexto. |

Use the localized title/description for OG metadata as well. Canonical/alternate behavior belongs to the brief.

## H1 — Hero

**Position:** first content section, above the fold where practical. Desktop: copy left, a single illustrative scene right. Mobile: copy, actions, note, scene. Keep the hero concise; the use-case selector follows immediately.

| Element         | EN                                                                                                                                                                                | ES                                                                                                                                                                                  |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Eyebrow         | Your desktop AI assistant                                                                                                                                                         | Tu asistente de IA en el escritorio                                                                                                                                                 |
| H1              | Find the words. Keep the thread.                                                                                                                                                  | Encuentra qué decir. Sigue el hilo.                                                                                                                                                 |
| Body            | Yui transcribes both sides of your call and helps when you ask. Get support with a question, use your prepared notes or share a screenshot to understand what is in front of you. | Yui transcribe ambos lados de tu llamada y te ayuda cuando lo pides. Recibe apoyo con una pregunta, consulta tus notas o comparte una captura para entender lo que tienes enfrente. |
| Capability note | Calls, notes and screenshots. Help when you ask.                                                                                                                                  | Llamadas, notas y capturas. Ayuda cuando la pides.                                                                                                                                  |

Actions: shared primary CTA, followed by “Explore all features” / “Explorar todas las funciones.” Primary filled; secondary text or outlined. Do not add unverified price, speed or availability badges.

**Hero scene:** reuse the exact team-meeting scene from H2.2 in a compact presentation, with its input excerpt visible. No second invented answer. Accessible visual label: EN “Illustrative conversation and Yui recap”; ES “Ejemplo ilustrativo de conversación y resumen de Yui”. The scene is a static illustration, not a video play control.

## H2 — Use-case selector

**ID:** `use-cases`.  
**Position:** immediately below the hero. Full-width section heading, selector, selected scene panel. Desktop: panel copy left and scene right. Mobile: two-by-two selector, selected heading/body, scene, benefits. The section title and all four tab labels are always visible.

| Element                   | EN                                                                                                                    | ES                                                                                                                                    |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Eyebrow                   | Built around your moment                                                                                              | Para lo que necesitas ahora                                                                                                           |
| H2                        | Where could you use a hand?                                                                                           | ¿En qué necesitas una mano?                                                                                                           |
| Introduction              | A difficult question. A decision to remember. A screen that needs explaining. See how Yui can help in each situation. | Una pregunta difícil. Una decisión que recordar. Una pantalla que necesitas entender. Mira cómo puede ayudarte Yui en cada situación. |
| Tab 1                     | Interviews                                                                                                            | Entrevistas                                                                                                                           |
| Tab 2                     | Team meetings                                                                                                         | Reuniones de equipo                                                                                                                   |
| Tab 3                     | Clients & sales                                                                                                       | Clientes y ventas                                                                                                                     |
| Tab 4                     | Your screen                                                                                                           | Tu pantalla                                                                                                                           |
| Selector accessible label | Choose a use case                                                                                                     | Elige un caso de uso                                                                                                                  |
| Scene badge, all tabs     | Illustrative example                                                                                                  | Ejemplo ilustrativo                                                                                                                   |
| Scene request label       | You ask                                                                                                               | Tú preguntas                                                                                                                          |
| Scene response label      | Yui                                                                                                                   | Yui                                                                                                                                   |

### H2.1 — Interviews

**Default active tab.** Scene: a technical question, a request for assistance and a compact proposed answer. Benefits follow the body as three short items.

| Element           | EN                                                                                                                                                                        | ES                                                                                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H3                | Organize your thoughts when the hard question comes.                                                                                                                      | Ordena tus ideas cuando llega la pregunta difícil.                                                                                                                                |
| Body              | Ask for help with the question you just heard. Prepare notes about your experience, or share a technical problem on screen and ask for a proposed solution.               | Pide ayuda con la pregunta que acabas de escuchar. Prepara notas sobre tu experiencia o comparte un problema técnico en pantalla para pedir una propuesta de solución.            |
| Benefit 1         | Get help answering the question in context.                                                                                                                               | Recibe ayuda para responder con contexto.                                                                                                                                         |
| Benefit 2         | Keep your projects and experience in prepared notes.                                                                                                                      | Ten tus proyectos y experiencia en notas preparadas.                                                                                                                              |
| Benefit 3         | Ask for an explanation when you want to go deeper.                                                                                                                        | Pide una explicación cuando quieras profundizar.                                                                                                                                  |
| Scene input label | In the conversation                                                                                                                                                       | En la conversación                                                                                                                                                                |
| Scene input       | How would you prevent a payment from being processed twice?                                                                                                               | ¿Cómo evitarías procesar dos veces un mismo pago?                                                                                                                                 |
| Scene request     | Help me answer.                                                                                                                                                           | Ayúdame a responder.                                                                                                                                                              |
| Scene response    | I would use an idempotency key per payment attempt and enforce uniqueness when recording it. A retry should return the original result rather than create another charge. | Usaría una clave de idempotencia por intento de pago y garantizaría su unicidad al registrarlo. Un reintento debería devolver el resultado original en lugar de crear otro cobro. |
| Detail link       | Explore answer assistance                                                                                                                                                 | Explorar la ayuda para responder                                                                                                                                                  |

Detail destination: `FEATURES#answers`. Do not claim interview success, employer approval, execution of generated code or guaranteed answers.

### H2.2 — Team meetings

| Element               | EN                                                                                                         | ES                                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| H3                    | Stay with the conversation. Recover what matters.                                                          | Sigue la conversación. Recupera lo importante.                                                                |
| Body                  | Ask what was said about a topic, clarify an open question or request a recap of agreements and next steps. | Consulta qué se dijo sobre un tema, aclara una duda pendiente o pide un resumen de acuerdos y próximos pasos. |
| Benefit 1             | Recover the thread when you need it.                                                                       | Recupera el hilo cuando lo necesites.                                                                         |
| Benefit 2             | Review decisions and open questions.                                                                       | Revisa decisiones y puntos abiertos.                                                                          |
| Benefit 3             | Keep the points you want to cover close by.                                                                | Ten a mano los puntos que quieres tratar.                                                                     |
| Scene input label     | Conversation excerpt                                                                                       | Fragmento de la conversación                                                                                  |
| Scene input line 1    | Let's keep Friday as the launch target.                                                                    | Mantengamos el viernes como objetivo de lanzamiento.                                                          |
| Scene input line 2    | Security review is still open. I'll follow up with that team today.                                        | La revisión de seguridad sigue pendiente. Hoy consultaré con ese equipo.                                      |
| Scene request         | Recap our launch discussion.                                                                               | Resume lo que hablamos del lanzamiento.                                                                       |
| Scene response line 1 | Agreement: keep Friday as the launch target.                                                               | Acuerdo: mantener el viernes como objetivo de lanzamiento.                                                    |
| Scene response line 2 | Open point: security review is still pending.                                                              | Punto abierto: la revisión de seguridad sigue pendiente.                                                      |
| Scene response line 3 | Next step: follow up with the security team today.                                                         | Próximo paso: consultar hoy con el equipo de seguridad.                                                       |
| Detail link           | Explore conversation tools                                                                                 | Explorar las herramientas de conversación                                                                     |

Detail destination: `FEATURES#conversation`. Present this as a shortened recap illustration, not proof of verbatim memory or automatic task assignment.

### H2.3 — Clients and sales

| Element           | EN                                                                                                                                                           | ES                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H3                | Bring the context to your next client question.                                                                                                              | Ten el contexto para la próxima pregunta del cliente.                                                                                                                         |
| Body              | Prepare your notes before the call. When a question comes up, ask Yui for help using the conversation and the information you supplied.                      | Prepara tus notas antes de la llamada. Cuando surja una pregunta, pide ayuda a Yui usando la conversación y la información que le diste.                                      |
| Benefit 1         | Keep client details and commercial terms in one profile.                                                                                                     | Reúne el contexto del cliente y las condiciones en un perfil.                                                                                                                 |
| Benefit 2         | Get help drafting a response to a question or objection.                                                                                                     | Recibe ayuda para formular una respuesta a una pregunta u objeción.                                                                                                           |
| Benefit 3         | Recap commitments and next steps.                                                                                                                            | Resume compromisos y próximos pasos.                                                                                                                                          |
| Scene notes label | Your prepared notes                                                                                                                                          | Tus notas preparadas                                                                                                                                                          |
| Scene notes       | Current price: $34 per seat/month. Same rate up to 60 seats.                                                                                                 | Precio actual: US$34 por usuario/mes. Misma tarifa hasta 60 usuarios.                                                                                                         |
| Scene input label | The client asks                                                                                                                                              | El cliente pregunta                                                                                                                                                           |
| Scene input       | What happens to the price if our team grows to 60 people?                                                                                                    | ¿Qué pasa con el precio si el equipo crece a 60 personas?                                                                                                                     |
| Scene request     | Help me answer using my pricing notes.                                                                                                                       | Ayúdame a responder usando mis notas de precios.                                                                                                                              |
| Scene response    | The per-seat rate stays at $34 a month up to 60 seats. Your total changes with the number of seats, but the per-seat price stays the same within that range. | La tarifa se mantiene en US$34 por usuario al mes hasta 60 usuarios. El total cambia con la cantidad de usuarios, pero el precio por usuario se mantiene dentro de ese rango. |
| Detail link       | Explore profiles and notes                                                                                                                                   | Explorar perfiles y notas                                                                                                                                                     |

Detail destination: `FEATURES#preparation`. The visible price is fictional client data, not Yui pricing. Keep it inside the labeled scene; never reuse it in a plan/pricing card.

### H2.4 — Your screen

| Element           | EN                                                                                                                                                               | ES                                                                                                                                                                              |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H3                | Ask about what is right in front of you.                                                                                                                         | Pregunta sobre lo que tienes enfrente.                                                                                                                                          |
| Body              | Capture your screen and ask about a table, a chart, an error or a technical problem. Yui uses the image you send to help you understand it.                      | Captura tu pantalla y pregunta sobre una tabla, un gráfico, un error o un problema técnico. Yui usa la imagen que envías para ayudarte a entenderlo.                            |
| Benefit 1         | Make sense of visible numbers and patterns.                                                                                                                      | Entiende los números y patrones visibles.                                                                                                                                       |
| Benefit 2         | Ask for a proposed solution to a technical problem.                                                                                                              | Pide una propuesta de solución a un problema técnico.                                                                                                                           |
| Benefit 3         | Get a draft reply to a message on screen.                                                                                                                        | Obtén un borrador para responder a un mensaje en pantalla.                                                                                                                      |
| Scene input label | Visible table: monthly revenue                                                                                                                                   | Tabla visible: ingresos mensuales                                                                                                                                               |
| Scene column 1    | Month                                                                                                                                                            | Mes                                                                                                                                                                             |
| Scene column 2    | Revenue                                                                                                                                                          | Ingresos                                                                                                                                                                        |
| Scene row 1       | January · $10,000                                                                                                                                                | Enero · US$10.000                                                                                                                                                               |
| Scene row 2       | February · $12,000                                                                                                                                               | Febrero · US$12.000                                                                                                                                                             |
| Scene row 3       | March · $9,000                                                                                                                                                   | Marzo · US$9.000                                                                                                                                                                |
| Scene request     | What stands out in this table?                                                                                                                                   | ¿Qué destaca en esta tabla?                                                                                                                                                     |
| Scene response    | March revenue is 25% below February. Check whether the change comes from fewer sales or a lower average sale value; this table alone does not explain the cause. | Los ingresos de marzo están un 25% por debajo de febrero. Revisa si el cambio viene de menos ventas o de un menor importe promedio; esta tabla por sí sola no explica la causa. |
| Condition         | Screen analysis requires an image-capable model.                                                                                                                 | El análisis de pantalla requiere un modelo compatible con imágenes.                                                                                                             |
| Detail link       | Explore screen assistance                                                                                                                                        | Explorar la ayuda con pantalla                                                                                                                                                  |

Detail destination: `FEATURES#screen`. Render the table as accessible HTML in the illustration, not a chart library or a mock uploaded Excel file.

## H3 — Core capabilities

**ID:** `core-features`.  
**Position:** below the selector. Desktop: three cards in one row; mobile: stacked. One icon or small schematic per card, no separate video.

| Element          | EN                                                                              | ES                                                                                      |
| ---------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Eyebrow          | The essentials                                                                  | Lo esencial                                                                             |
| H2               | Three ways to bring context into the moment.                                    | Tres formas de tener contexto a mano.                                                   |
| Card 1 title     | What is being said                                                              | Lo que se está diciendo                                                                 |
| Card 1 body      | Transcribe your microphone and computer audio, then ask about the conversation. | Transcribe tu micrófono y el audio de tu computadora, y pregunta sobre la conversación. |
| Card 2 title     | What you already know                                                           | Lo que ya sabes                                                                         |
| Card 2 body      | Prepare notes and preferences for each profile, ready for contextual questions. | Prepara notas y preferencias para cada perfil y úsalas en tus preguntas con contexto.   |
| Card 3 title     | What you can see                                                                | Lo que tienes enfrente                                                                  |
| Card 3 body      | Send a screenshot to an image-capable model and ask about its visible contents. | Envía una captura a un modelo compatible con imágenes y pregunta sobre lo que muestra.  |
| Link below cards | See all Yui features                                                            | Ver todas las funciones de Yui                                                          |

Link destination: `FEATURES`. No promise that every action always uses all three sources.

## H4 — How it works

**ID:** `how-it-works`.  
**Position:** after core cards. Three numbered steps left to right on desktop, top to bottom on mobile. No large scene.

| Element      | EN                                                                               | ES                                                                                         |
| ------------ | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| H2           | Prepare. Start. Ask.                                                             | Prepara. Inicia. Pregunta.                                                                 |
| Step 1 title | Prepare your context                                                             | Prepara tu contexto                                                                        |
| Step 1 body  | Choose your AI setup and add any notes you want to use during the conversation.  | Elige cómo usar la IA y añade las notas que quieras consultar durante la conversación.     |
| Step 2 title | Start your session                                                               | Inicia tu sesión                                                                           |
| Step 2 body  | Start transcription when you are ready. Keep the assistant close while you talk. | Inicia la transcripción cuando estés listo. Mantén el asistente a mano mientras conversas. |
| Step 3 title | Ask for the help you need                                                        | Pide la ayuda que necesitas                                                                |
| Step 3 body  | Ask a question, request a recap or send a screenshot for analysis.               | Haz una pregunta, pide un resumen o envía una captura para analizarla.                     |

## H5 — Processing and control

**ID:** `your-data`.  
**Position:** compact text band after the workflow, before the closing CTA. Desktop: heading left, body and link right; mobile: heading, body, link. No security seals or absolute privacy slogans.

| Element | EN                                                                                                                                                                                                        | ES                                                                                                                                                                                                                                                |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H2      | Choose how your AI processes a question.                                                                                                                                                                  | Elige cómo procesa la IA tus preguntas.                                                                                                                                                                                                           |
| Body    | Yui supports local transcription and local or cloud reasoning. Cloud requests send their included content to your selected provider. Model capabilities and setup determine which features are available. | Yui permite transcribir en local y usar razonamiento local o en la nube. Las consultas en la nube envían el contenido incluido al proveedor que elijas. Las capacidades del modelo y su configuración determinan qué funciones están disponibles. |
| Link    | Understand models and data                                                                                                                                                                                | Conocer los modelos y el uso de datos                                                                                                                                                                                                             |

Destination: `FEATURES#models-and-data`.

## H6 — Closing CTA

**ID:** `get-yui`.  
**Position:** final Home section, centered, one title, one body and at most two actions. Features F9 reuses the same state-specific component.

### State A — No verified public download (current default)

| Element           | EN                                                                                | ES                                                                                                    |
| ----------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| H2                | Meet Yui before your next call.                                                   | Conoce a Yui antes de tu próxima llamada.                                                             |
| Body              | Explore how Yui can help with conversations, prepared notes and screen questions. | Descubre cómo puede ayudarte Yui con tus conversaciones, tus notas y las preguntas sobre tu pantalla. |
| Availability note | A public download is not available yet.                                           | La descarga pública todavía no está disponible.                                                       |
| Home primary      | Explore all features                                                              | Explorar todas las funciones                                                                          |
| Home secondary    | See the use cases                                                                 | Ver los casos de uso                                                                                  |
| Features primary  | See Yui in context                                                                | Ver los casos de uso de Yui                                                                           |

Home primary → `FEATURES`; Home secondary and Features primary → `HOME#use-cases`. No self-link and no waitlist without a real destination.

### State B — Verified public download

| Element                             | EN                                                                       | ES                                                                              |
| ----------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| H2                                  | Bring Yui to your next call.                                             | Lleva a Yui a tu próxima llamada.                                               |
| Body                                | Get help with the question, the conversation and what is on your screen. | Recibe ayuda con la pregunta, la conversación y lo que tienes en pantalla.      |
| Primary                             | Download for Mac                                                         | Descargar para Mac                                                              |
| Secondary                           | Explore the use cases                                                    | Explorar los casos de uso                                                       |
| Requirements note, only if verified | For Mac with Apple silicon. Setup and model downloads may be required.   | Para Mac con Apple silicon. Puede requerir configuración y descarga de modelos. |

Primary → verified release URL; secondary → `HOME#use-cases`. If the release requirements differ, update this note to match the artifact. Do not add “free during beta” without an owner-confirmed offer.

# Page 2 — Features

**Routes:** `/features`, `/en/features`, `/es/features`.  
**Reading order:** G0 → F0 → F1 → F2 → F3 → F4 → F5 → F6 → F7 → F8 → F9 → G1.

## Features metadata

| Field       | EN                                                                                                                                                    | ES                                                                                                                                                                                      |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Title       | Yui features — Calls, answers, screen and context                                                                                                     | Funciones de Yui — Llamadas, respuestas, pantalla y contexto                                                                                                                            |
| Description | Explore Yui's transcription, answer assistance, screen analysis, profiles and recaps. Learn how local models and cloud providers affect each feature. | Explora la transcripción, la ayuda para responder, el análisis de pantalla, los perfiles y los resúmenes de Yui. Conoce cómo influyen los modelos locales y los proveedores en la nube. |

## F0 — Features hero

**Position:** below shared navigation. Centered narrow text; no full hero illustration. One H1, body and anchor CTA.

| Element | EN                                                                                                                            | ES                                                                                                                                          |
| ------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Eyebrow | Yui features                                                                                                                  | Funciones de Yui                                                                                                                            |
| H1      | Explore what Yui can help you do.                                                                                             | Explora todo lo que puedes hacer con Yui.                                                                                                   |
| Body    | From following a conversation to understanding a screen: explore the tools, the context they use and the choices you control. | Desde seguir una conversación hasta entender una pantalla: explora las herramientas, el contexto que usan y las opciones que puedes elegir. |
| Primary | Browse features                                                                                                               | Explorar funciones                                                                                                                          |

Primary destination: `#feature-index`.

## F1 — Category index

**ID:** `feature-index`.  
**Position:** below F0. Six compact links wrapping into rows on desktop; two columns on mobile. Normal document flow, not a second sticky mobile header.

| EN               | ES                   | Destination        |
| ---------------- | -------------------- | ------------------ |
| Conversation     | Conversación         | `#conversation`    |
| Answers          | Respuestas           | `#answers`         |
| Screen           | Pantalla             | `#screen`          |
| Preparation      | Preparación          | `#preparation`     |
| Desktop workflow | Uso en el escritorio | `#desktop`         |
| Models and data  | Modelos y datos      | `#models-and-data` |

Accessible label: EN “Feature categories”; ES “Categorías de funciones”.

## F2 — Conversation

**ID:** `conversation`.  
**Position:** first catalog section. Heading and introduction above four cards in a two-by-two desktop grid; single column on mobile.

| Element       | EN                                                                                                                                             | ES                                                                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| H2            | Keep the conversation within reach.                                                                                                            | Ten la conversación a mano.                                                                                                                 |
| Introduction  | Turn what is being said into context you can ask about.                                                                                        | Convierte lo que se está diciendo en contexto que puedes consultar.                                                                         |
| C01 title     | Transcription from both sides                                                                                                                  | Transcripción de ambos lados                                                                                                                |
| C01 body      | Capture speech from your microphone and computer audio as text during the session.                                                             | Convierte en texto lo que se escucha por tu micrófono y el audio de tu computadora durante la sesión.                                       |
| C01 condition | Audio sources do not identify every participant by name.                                                                                       | Las fuentes de audio no identifican por nombre a cada participante.                                                                         |
| C02 title     | Questions about the conversation                                                                                                               | Preguntas sobre la conversación                                                                                                             |
| C02 body      | Ask what was said about a topic or request help with a point you want to clarify. Yui uses the conversation context available to that request. | Pregunta qué se dijo sobre un tema o pide ayuda para aclarar un punto. Yui usa el contexto de la conversación disponible para esa consulta. |
| C03 title     | Structured recaps                                                                                                                              | Resúmenes estructurados                                                                                                                     |
| C03 body      | Request a recap with a summary, agreements, open points and next steps.                                                                        | Pide un resumen con acuerdos, puntos abiertos y próximos pasos.                                                                             |
| C04 title     | Session controls                                                                                                                               | Controles de sesión                                                                                                                         |
| C04 body      | Start, pause and resume capture from the session controls.                                                                                     | Inicia, pausa y reanuda la captura desde los controles de sesión.                                                                           |

Publication check for C04: verify the current UI and capture behavior before shipping. If unavailable in the target build, omit the card and report it; do not implement a desktop feature in this website task.

## F3 — Answers

**ID:** `answers`.  
**Position:** below Conversation. Four cards, two columns on desktop and one on mobile. No fabricated response-speed badges.

| Element       | EN                                                                                                                                                                            | ES                                                                                                                                                                   |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H2            | Get help with what to say or solve next.                                                                                                                                      | Recibe ayuda para responder o resolver lo que sigue.                                                                                                                 |
| Introduction  | Ask for a useful answer first, then more explanation when you need it.                                                                                                        | Pide primero una respuesta útil y después más explicación si la necesitas.                                                                                           |
| C05 title     | Help with the latest question                                                                                                                                                 | Ayuda con la última pregunta                                                                                                                                         |
| C05 body      | Ask Yui for help with a recent unanswered question in the conversation, without rewriting the whole exchange.                                                                 | Pide ayuda con una pregunta reciente que quedó sin responder, sin volver a escribir toda la conversación.                                                            |
| C06 title     | Technical and conceptual questions                                                                                                                                            | Preguntas técnicas y conceptuales                                                                                                                                    |
| C06 body      | Ask for an explanation, a concrete example or a proposed approach to a problem.                                                                                               | Pide una explicación, un ejemplo concreto o una propuesta para abordar un problema.                                                                                  |
| C07 title     | More explanation when you ask                                                                                                                                                 | Más explicación cuando la pides                                                                                                                                      |
| C07 body      | Follow an answer with a request to explain the solution, its assumptions and relevant edge cases.                                                                             | Después de una respuesta, pide que explique la solución, sus supuestos y los casos especiales relevantes.                                                            |
| C08 title     | Contextual or general questions                                                                                                                                               | Preguntas con contexto o generales                                                                                                                                   |
| C08 body      | Use a contextual question with your profile material and conversation, or ask a general question without including them. A contextual question can also include a screenshot. | Haz una pregunta con el material de tu perfil y la conversación, o una pregunta general sin incluirlos. Una pregunta con contexto también puede incluir una captura. |
| C08 condition | Quick actions use different sources; screen analysis does not automatically include your call or notes.                                                                       | Las acciones rápidas usan fuentes distintas; el análisis de pantalla no incluye automáticamente tu llamada ni tus notas.                                             |

## F4 — Screen

**ID:** `screen`.  
**Position:** below Answers. Visible model condition immediately below the introduction. Four cards, two columns on desktop and one on mobile.

| Element           | EN                                                                                                                                                            | ES                                                                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H2                | Work with what is visible on your screen.                                                                                                                     | Trabaja con lo que se ve en tu pantalla.                                                                                                                                   |
| Introduction      | Send a capture when you want help. The image gives Yui the visual information for your request.                                                               | Envía una captura cuando quieras ayuda. La imagen aporta la información visual para tu consulta.                                                                           |
| Section condition | Requires a model that supports images. A capture only includes what is visible.                                                                               | Requiere un modelo compatible con imágenes. Una captura solo incluye lo que se ve.                                                                                         |
| C09 title         | Screen capture on demand                                                                                                                                      | Captura de pantalla cuando la necesitas                                                                                                                                    |
| C09 body          | Capture your screen and ask about the content you choose to send.                                                                                             | Captura tu pantalla y pregunta sobre el contenido que decides enviar.                                                                                                      |
| C10 title         | Tables, charts and numbers                                                                                                                                    | Tablas, gráficos y números                                                                                                                                                 |
| C10 body          | Ask for a summary, a visible pattern or help with a formula using the information in the image.                                                               | Pide un resumen, identifica un patrón visible o solicita ayuda con una fórmula usando la información de la imagen.                                                         |
| C10 condition     | Hidden cells, other sheets and unreadable values are not available from a screenshot.                                                                         | Las celdas ocultas, otras hojas y los valores ilegibles no están disponibles en una captura.                                                                               |
| C11 title         | Code, challenges and errors                                                                                                                                   | Código, ejercicios y errores                                                                                                                                               |
| C11 body          | Ask for a proposed solution to a visible programming problem or help understanding an error. When the task specifies a language, Yui is instructed to use it. | Pide una propuesta de solución a un problema de programación visible o ayuda para entender un error. Si el problema indica un lenguaje, Yui tiene instrucciones de usarlo. |
| C11 condition     | Generated code is a proposal; Yui does not run it to verify the result.                                                                                       | El código generado es una propuesta; Yui no lo ejecuta para verificar el resultado.                                                                                        |
| C12 title         | Reply drafts                                                                                                                                                  | Borradores de respuesta                                                                                                                                                    |
| C12 body          | Show a message on screen and ask for a reply draft you can review and use.                                                                                    | Muestra un mensaje en pantalla y pide un borrador de respuesta para revisarlo y usarlo.                                                                                    |

## F5 — Preparation

**ID:** `preparation`.  
**Position:** below Screen. Four cards. An optional small visual may show `client-notes.md` as a text note; never a PDF/Excel upload box.

| Element       | EN                                                                                                                  | ES                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| H2            | Bring the context you already have.                                                                                 | Trae el contexto que ya tienes.                                                                                                    |
| Introduction  | Prepare useful facts and preferences before the conversation starts.                                                | Prepara los datos y las preferencias útiles antes de empezar la conversación.                                                      |
| C13 title     | Separate profiles                                                                                                   | Perfiles separados                                                                                                                 |
| C13 body      | Organize different contexts for interviews, clients or projects in separate profiles.                               | Organiza contextos distintos para entrevistas, clientes o proyectos en perfiles separados.                                         |
| C14 title     | Prepared notes                                                                                                      | Notas preparadas                                                                                                                   |
| C14 body      | Add text notes with project details, prices, experience or other facts you want available for contextual questions. | Añade notas de texto con detalles de proyectos, precios, experiencia u otros datos que quieras usar en tus preguntas con contexto. |
| C14 condition | Profile notes use Markdown text; this is not a promise of PDF or spreadsheet import.                                | Las notas del perfil usan texto Markdown; no equivale a importar archivos PDF ni hojas de cálculo.                                 |
| C15 title     | Answer preferences                                                                                                  | Preferencias de respuesta                                                                                                          |
| C15 body      | Describe your role and how you prefer answers to be phrased in the profile instructions.                            | Describe tu rol y cómo prefieres que se expresen las respuestas en las instrucciones del perfil.                                   |
| C16 title     | Conversation checklist                                                                                              | Checklist para la conversación                                                                                                     |
| C16 body      | Prepare the points you want to cover and keep the checklist available during the session.                           | Prepara los puntos que quieres tratar y ten la checklist disponible durante la sesión.                                             |

Publication check for C16: verify the current session checklist UI. Do not imply automatic completion detection or task assignment.

## F6 — Desktop workflow

**ID:** `desktop`.  
**Position:** below Preparation. Four cards; a single small panel illustration is optional. Avoid a second use-case selector.

| Element      | EN                                                                                                                       | ES                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| H2           | Keep assistance close while you work.                                                                                    | Ten la ayuda a mano mientras trabajas.                                                                                      |
| Introduction | Use the desktop panel and session controls alongside your conversation.                                                  | Usa el panel de escritorio y los controles de sesión junto a tu conversación.                                               |
| C17 title    | Floating assistant panel                                                                                                 | Panel flotante del asistente                                                                                                |
| C17 body     | Open the assistant panel when you need it and position your session windows where they work for you.                     | Abre el panel del asistente cuando lo necesites y coloca las ventanas de la sesión donde te resulten cómodas.               |
| C18 title    | Keyboard shortcuts                                                                                                       | Atajos de teclado                                                                                                           |
| C18 body     | Use configurable shortcuts for common actions such as opening the panel, capturing the screen and asking about the call. | Usa atajos configurables para acciones frecuentes como abrir el panel, capturar la pantalla y pedir ayuda sobre la llamada. |
| C19 title    | Review session answers                                                                                                   | Revisa las respuestas de la sesión                                                                                          |
| C19 body     | Move between answers in the session thread to return to information you want to read again.                              | Navega entre las respuestas del hilo de la sesión para volver a la información que quieres releer.                          |
| C20 title    | Saved session records                                                                                                    | Registros de sesiones guardados                                                                                             |
| C20 body     | Keep local session records for later review.                                                                             | Conserva registros locales de las sesiones para revisarlos después.                                                         |

Publication checks: verify current panel actions and saved-session review flow. Do not show a cross-meeting AI search interface or claim complete memory across calls; neither is established by local session storage.

## F7 — Models and data

**ID:** `models-and-data`.  
**Position:** below Desktop workflow. Four cards with visible conditions, then one full-width explanation. This section is the destination for every “Your data” link; it is a product explanation, not a legal privacy policy.

| Element           | EN                                                                                                                                                                             | ES                                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H2                | Choose your model. Understand what it receives.                                                                                                                                | Elige tu modelo. Conoce qué información recibe.                                                                                                                                                       |
| Introduction      | Transcription and answer generation are different steps. Your setup determines where each runs.                                                                                | La transcripción y la generación de respuestas son pasos distintos. Tu configuración determina dónde se ejecuta cada uno.                                                                             |
| C21 title         | Local transcription                                                                                                                                                            | Transcripción local                                                                                                                                                                                   |
| C21 body          | Run the supported transcription engine on your computer to turn captured speech into text.                                                                                     | Ejecuta el motor de transcripción compatible en tu computadora para convertir el audio capturado en texto.                                                                                            |
| C21 condition     | Requires the engine and model to be installed.                                                                                                                                 | Requiere tener instalados el motor y el modelo.                                                                                                                                                       |
| C22 title         | Local reasoning                                                                                                                                                                | Razonamiento local                                                                                                                                                                                    |
| C22 body          | Use a supported local model to generate answers on your computer.                                                                                                              | Usa un modelo local compatible para generar respuestas en tu computadora.                                                                                                                             |
| C22 condition     | Availability and performance depend on your hardware and model setup. Text-only models cannot analyze screenshots.                                                             | La disponibilidad y el rendimiento dependen de tu equipo y la configuración del modelo. Los modelos de texto no pueden analizar capturas.                                                             |
| C23 title         | Your choice of cloud provider                                                                                                                                                  | El proveedor en la nube que elijas                                                                                                                                                                    |
| C23 body          | Configure your own API credentials for Gemini, OpenAI or Anthropic to use a supported model from that provider.                                                                | Configura tus propias credenciales de API de Gemini, OpenAI o Anthropic para usar un modelo compatible de ese proveedor.                                                                              |
| C23 condition     | Requests send their included content to the provider. Provider charges may apply.                                                                                              | Las consultas envían el contenido incluido al proveedor. Pueden aplicarse cargos del proveedor.                                                                                                       |
| C24 title         | Local profile and session files                                                                                                                                                | Archivos locales de perfiles y sesiones                                                                                                                                                               |
| C24 body          | Store profile notes and session records as local files on your computer.                                                                                                       | Guarda las notas de tus perfiles y los registros de sesiones como archivos locales en tu computadora.                                                                                                 |
| Explanation title | Local storage and local processing are not the same thing.                                                                                                                     | Guardar en local y procesar en local son cosas distintas.                                                                                                                                             |
| Explanation body  | A session can be stored locally while a question is processed by a cloud model. When you choose a cloud provider, the text and images included in that request are sent to it. | Una sesión puede guardarse en local mientras una pregunta se procesa con un modelo en la nube. Cuando eliges un proveedor en la nube, se le envían el texto y las imágenes incluidos en esa consulta. |

## F8 — FAQ

**ID:** `questions`.  
**Position:** below Models and data. Single column, readable width. Prefer native disclosure elements with accessible summaries; answers are present in the rendered document. Conditions in feature cards stay visible even if FAQ items are collapsed.

| Item | EN question / answer                                                                                                                                                                                                                                                        | ES question / answer                                                                                                                                                                                                                                                                                                 |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1   | **Are these separate app modes?** Interviews, team meetings, client calls and screen assistance are examples of how to use Yui. The website selector changes the example, not your app settings.                                                                            | **¿Son modos distintos de la app?** Las entrevistas, las reuniones de equipo, las llamadas con clientes y la ayuda con pantalla son ejemplos de cómo usar Yui. El selector del sitio cambia el ejemplo, no la configuración de tu app.                                                                               |
| Q2   | **Does every question use all my context?** No. A contextual question can use your profile material and conversation, with a screenshot when attached. Screen analysis uses the image without automatically including your call or notes.                                   | **¿Cada pregunta usa todo mi contexto?** No. Una pregunta con contexto puede usar el material de tu perfil y la conversación, además de una captura si la adjuntas. El análisis de pantalla usa la imagen sin incluir automáticamente tu llamada ni tus notas.                                                       |
| Q3   | **Can Yui read my entire spreadsheet?** A screenshot shows only the visible content. It does not provide hidden rows, other sheets or the complete workbook.                                                                                                                | **¿Yui puede leer toda mi hoja de cálculo?** Una captura muestra solo el contenido visible. No aporta las filas ocultas, otras hojas ni el archivo completo.                                                                                                                                                         |
| Q4   | **Can I use screen analysis with a local model?** Only if that model supports images. Do not assume that a local text model can analyze a screenshot.                                                                                                                       | **¿Puedo analizar la pantalla con un modelo local?** Solo si ese modelo admite imágenes. No asumas que un modelo local de texto puede analizar una captura.                                                                                                                                                          |
| Q5   | **Does all my data stay on my computer?** Local models process locally. When you use a cloud provider, the content included in the request is sent to that provider. Local session storage does not change that.                                                            | **¿Todos mis datos se quedan en mi computadora?** Los modelos locales procesan en local. Si usas un proveedor en la nube, se le envía el contenido incluido en la consulta. Que la sesión se guarde en local no cambia eso.                                                                                          |
| Q6   | **Does Yui send messages or run generated code?** The capabilities described here provide answers, explanations and drafts. They do not send your reply or execute generated code for you.                                                                                  | **¿Yui envía mensajes o ejecuta el código que genera?** Las funciones descritas aquí ofrecen respuestas, explicaciones y borradores. No envían tu respuesta ni ejecutan por ti el código generado.                                                                                                                   |
| Q7   | **Will Yui be hidden when I share my screen?** Yui includes capture-protection mechanisms. Their effectiveness depends on the operating system and capture method. Check your sharing setup before relying on them.                                                         | **¿Yui se oculta cuando comparto pantalla?** Yui incluye mecanismos de protección frente a capturas. Su eficacia depende del sistema operativo y del método de captura. Comprueba tu configuración antes de depender de ellos.                                                                                       |
| Q8   | **What do I need to get started?** A compatible build, the required system permissions and a configured model setup. Local use requires model downloads; cloud use requires your own provider credentials. Check the release requirements when a public build is available. | **¿Qué necesito para empezar?** Una versión compatible, los permisos del sistema necesarios y los modelos configurados. El uso local requiere descargar modelos; el uso en la nube requiere tus propias credenciales del proveedor. Revisa los requisitos de la versión cuando haya una descarga pública disponible. |

Q7 is conditional on checking the capture-protection feature in the target build before publication, as required by the brief. Do not promote it into an unconditional hero claim. This section intentionally makes no price promise.

## F9 — Closing CTA

**ID:** `get-yui`. Use H6's shared component and the same site-wide availability state. In the no-download state, use the Features-specific primary action back to Home's scenarios; do not link back to this page as its own main CTA.

## G1 — Shared footer

**Position:** bottom of both pages. Desktop: brand and descriptor left, links right, copyright on its own final line. Mobile: brand, descriptor, links, copyright.

| Element       | EN                                         | ES                                                  | Destination                |
| ------------- | ------------------------------------------ | --------------------------------------------------- | -------------------------- |
| Brand         | Yui                                        | Yui                                                 | `HOME`                     |
| Descriptor    | AI help for your conversations and screen. | Ayuda con IA para tus conversaciones y tu pantalla. | None                       |
| Home link     | Home                                       | Inicio                                              | `HOME`                     |
| Features link | Features                                   | Funciones                                           | `FEATURES`                 |
| Data link     | Models and data                            | Modelos y datos                                     | `FEATURES#models-and-data` |
| Copyright     | © 2026 Yui                                 | © 2026 Yui                                          | None                       |

Do not label the product-data section “Privacy policy.” If a real legal policy exists by implementation time, add its verified link separately with EN “Privacy policy” / ES “Política de privacidad.” No placeholder social links.

## Copy completeness and release checklist

- Home: one hero, four full scenario panels, three core cards, three workflow steps, processing explanation and availability-aware CTA.
- Features: six categories containing 24 customer-facing capability cards, eight FAQ entries and the shared CTA.
- Both pages: navigation, footer, metadata, locale-preserving destinations and responsive reading order.
- H2 example arithmetic is intentional: March 9,000 versus February 12,000 is a 25% decrease. The example does not establish its cause.
- C04, C16, C17–C20 and Q7 require the current-build UI/behavior checks identified in the brief before publication. If a check fails, omit or narrow the relevant copy and record why.
- Release URL, domain, platform requirements and any future pricing statement must be checked before deployment. These documents authorize no deployment.
- Treat the proposed headlines and four scenario labels as editable editorial choices. Preserve the owner's approved split between a focused Home and a detailed Features page.
