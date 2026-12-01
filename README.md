# Family Hub

## Brief para revisar y mejorar el producto

Este documento describe el estado actual de Family Hub y sirve como punto de partida para que un desarrollador evalúe qué conviene mejorar antes de publicar la aplicación. La intención no es imponer una solución técnica: primero hay que aclarar cómo la usará la familia y, a partir de eso, proponer prioridades, riesgos y una hoja de ruta.

## 1. Qué es la aplicación

Family Hub es un panel familiar en español para organizar rutinas, tareas, puntos, recompensas, desayunos, cenas y agenda. La interfaz intenta que las acciones habituales sean rápidas y visibles desde una sola página, y que un adulto pueda ajustar el contenido desde un Centro de control.

El proyecto está construido como una aplicación web de cliente. En el estado actual no hay API propia ni base de datos remota: los datos editables se guardan en el almacenamiento local del navegador.

## 2. Qué se puede hacer hoy

### Resumen familiar

- Ver a los miembros de la familia y seleccionar «Todos» o una persona.
- Consultar tareas y el progreso de las rutinas.
- Marcar una tarea como completada o pendiente. Completarla suma sus puntos al miembro asignado; deshacerla resta esos puntos, sin permitir que el total baje de cero.
- Consultar la agenda y añadir eventos manuales asociados a un miembro.
- Elegir el desayuno de hoy para Laura y Álvaro.
- Planificar una cena para cada día de la semana.
- Canjear recompensas cuando hay puntos suficientes.
- Elegir entre una o dos columnas, ocultar paneles y cambiar su orden desde Config.

Las rutinas recurrentes se reinician al cambiar el día local del dispositivo. También hay una acción manual para reiniciar las rutinas recurrentes del día sin borrar los puntos.

### Centro de control

La pestaña **Config** permite:

- Cambiar los nombres y avatares de los miembros existentes.
- Crear, editar y eliminar tareas; asignarlas a un miembro; definir bloque horario, puntos y recurrencia.
- Gestionar opciones de desayuno y cena.
- Gestionar recompensas y su coste en puntos.
- Crear, editar y eliminar eventos manuales.
- Personalizar la distribución del resumen.

Los cambios se guardan automáticamente en el navegador actual.

### Google Calendar

Existe una integración opcional de solo lectura con el calendario principal de Google:

- Solicita autorización en el navegador con Google Identity Services.
- Consulta los eventos del día actual según la zona horaria local.
- No copia los eventos de Google a los datos editables de Family Hub.
- Mantiene el token de acceso en memoria; no lo guarda en `localStorage`.

La integración no estará activa hasta configurar el OAuth Client ID y los orígenes permitidos en Google Cloud.

## 3. Estructura técnica

- **React, TypeScript y Vite**. El punto de entrada está en `src/main.tsx`.
- **`src/App.tsx`** contiene el estado principal, las reglas de puntos, las vistas del resumen y la conexión entre los paneles.
- **`src/ControlCenter.tsx`** implementa la edición de contenido y de la distribución del resumen.
- **`src/data/mockData.ts`** proporciona los datos de ejemplo iniciales.
- **`src/types/family.ts`** define las estructuras de los miembros, tareas, eventos, recompensas y opciones.
- **`src/services/googleCalendar.ts`** encapsula la carga de Google Identity Services, la solicitud de acceso y la lectura de eventos.
- **`src/App.css` y `src/index.css`** contienen los estilos de los paneles y las reglas generales y adaptables a distintos tamaños.

El estado editable se persiste en `localStorage` con claves `familyHub_*`. Al no haber servidor, esos datos no se comparten entre navegadores ni dispositivos.

## 4. Límites y puntos que conviene evaluar

### Prioridad alta: uso real y persistencia

1. **Aclarar si todos los dispositivos deben compartir los mismos datos.** Si la respuesta es sí, `localStorage` no basta: hace falta diseñar persistencia remota, acceso y sincronización. Una página publicada puede abrirse desde distintos dispositivos, pero cada navegador seguirá teniendo sus propios datos mientras no exista un servicio compartido.
2. **Definir quién puede editar y quién puede consultar.** Ahora no hay inicio de sesión, perfiles, roles ni separación entre familias. Antes de escoger backend, aclarar si la app será privada para un único hogar o si podría alojar varias familias.
3. **Proteger los datos de uso diario.** Definir copias de seguridad, recuperación, exportación/importación y qué pasa si se borran los datos del navegador o se cambia de dispositivo.
4. **Separar datos de ejemplo y datos reales.** La app parte de datos de muestra. Acordar cómo se inicializa un hogar nuevo y cómo evitar sobrescribir información real al restablecer los datos.

### Prioridad alta: reglas del producto

5. **Precisar el modelo de puntos.** Actualmente el saldo se ajusta al completar o deshacer tareas y al canjear recompensas. Conviene acordar cómo resolver correcciones posteriores, cambios de puntos en tareas ya completadas, acciones simultáneas y un historial de movimientos auditable.
6. **Definir el ciclo de vida de una recompensa.** Al canjearla queda marcada como no disponible. Aclarar si se puede canjear una sola vez, si debe volver a estar disponible, quién la repone y si se necesita guardar el historial de canjes.
7. **Acordar qué significa «hoy» para cada sección.** Las rutinas usan la fecha local y los eventos de Google son del día actual. Los eventos manuales tienen un campo de día de texto libre. Sería útil decidir si la agenda debe ser diaria, semanal o navegable por fechas, y representar las fechas de forma consistente.
8. **Revisar el reinicio de rutinas y las zonas horarias.** Confirmar qué sucede al cambiar de día, al abrir la app en otro dispositivo o en una zona horaria distinta, y si todas las tareas recurrentes deben reiniciarse con la misma regla.

### Prioridad media: flexibilidad y experiencia

9. **Generalizar la gestión de miembros.** Config permite editar nombres y avatares, pero no añadir o eliminar miembros. Además, algunas vistas de rutinas y desayuno usan los identificadores fijos `m3` y `m4`. Si la familia debe poder cambiar de tamaño o composición, conviene eliminar esas suposiciones y definir qué secciones corresponden a cada miembro.
10. **Revisar los casos límite del Centro de control.** Por ejemplo: borrar un miembro que tiene tareas o eventos asignados, borrar la opción de desayuno seleccionada, vaciar una lista de opciones, cambiar una recompensa ya canjeada o editar puntos de una tarea completada.
11. **Comprobar el diseño en móvil y tablet.** La aplicación tiene reglas adaptables, pero conviene validar los flujos reales en pantallas pequeñas: navegación, listas largas, formularios de Config y controles de la semana.
12. **Revisar accesibilidad y claridad.** Validar navegación con teclado, foco visible, contraste, etiquetas de formularios, anuncios de cambios y uso de lectores de pantalla. Los emojis y el color no deberían ser la única forma de comunicar estados.
13. **Mejorar el feedback y la prevención de errores.** Evaluar confirmaciones para acciones irreversibles, edición accidental, estados vacíos, errores al guardar y una forma clara de deshacer cambios.

### Prioridad media: Google Calendar

14. **Completar la configuración por entorno.** El ID de cliente debe configurarse para cada entorno y el origen publicado debe autorizarse en Google Cloud. No se debe incorporar un secreto de cliente al frontend.
15. **Probar el flujo de autorización y sus errores.** Revisar rechazo del consentimiento, revocación, expiración del token, falta de conexión, respuestas de error y funcionamiento en móvil.
16. **Decidir el alcance de la agenda.** Actualmente se consulta solo el calendario principal y solo en lectura. Si se necesitan varios calendarios, crear/editar eventos o mostrar fechas futuras, definirlo explícitamente antes de ampliar permisos.

### Calidad técnica

17. Añadir pruebas focalizadas para reglas de puntos, reinicio diario, persistencia, configuración y calendario.
18. Validar y versionar los datos leídos del almacenamiento local. Actualmente se intenta leer JSON y se usa un valor de respaldo si no puede parsearse; una migración será importante al cambiar el modelo de datos.
19. Revisar manejo de errores de escritura y límites de `localStorage`, especialmente cuando el usuario tiene datos reales.
20. Acordar navegadores compatibles, privacidad, retención de datos y requisitos de seguridad antes de elegir una solución remota.

## 5. Preguntas para la conversación con el desarrollador

Para que la propuesta de mejora responda a necesidades reales, conviene llegar a estas decisiones:

- ¿La app será para un solo hogar o para varias familias?
- ¿Cuántas personas la usarán y desde qué dispositivos?
- ¿Todos necesitan ver y editar lo mismo en tiempo real?
- ¿Se requiere inicio de sesión? ¿Quién puede editar configuración o canjear recompensas?
- ¿Qué datos son importantes y no se pueden perder? ¿Hace falta exportar o restaurar una copia?
- ¿Las tareas y los puntos necesitan historial, límites o aprobación de un adulto?
- ¿Las recompensas se pueden canjear varias veces? ¿Cómo vuelven a estar disponibles?
- ¿La agenda debe mostrar solo hoy, una semana o fechas futuras? ¿Google Calendar seguirá siendo solo de lectura?
- ¿Hay que mantener los datos actuales o se puede empezar con una configuración limpia?
- ¿Qué dispositivos, tamaño de pantalla y nivel de accesibilidad se consideran prioritarios?
- ¿Hay un dominio, proveedor de hosting o presupuesto ya decidido?

## 6. Propuesta de orden de trabajo

Una secuencia razonable para revisar el proyecto, sin comprometerse todavía con una implementación concreta:

1. **Descubrimiento:** responder las preguntas del apartado anterior y acordar los flujos principales.
2. **Revisión funcional y visual:** recorrer el resumen y Config en móvil y escritorio; registrar problemas con ejemplos y capturas.
3. **Decisión de datos:** acordar persistencia local o remota, identidad, permisos, copias de seguridad y estrategia de migración.
4. **Ajustes de producto:** cerrar reglas de miembros, tareas, puntos, canjes, agenda y reinicios.
5. **Mejoras y pruebas:** abordar primero errores de datos y reglas; añadir pruebas de los flujos críticos y hacer una pasada de accesibilidad.
6. **Preparación de publicación:** elegir hosting, configurar variables públicas necesarias, dominio y OAuth, y verificar la experiencia publicada con datos de prueba.

La publicación debería ser una etapa posterior a las decisiones de datos y privacidad. Si la app va a ser accesible desde Internet, publicar antes de definir quién puede ver o editar los datos podría crear expectativas incorrectas sobre privacidad y sincronización.

## 7. Cómo ejecutar y comprobar el proyecto

Requiere Node.js y npm. Desde la raíz:

```sh
npm install
npm run dev
```

Comprobaciones disponibles:

```sh
npm run lint
npm run build
```

El proyecto no declara actualmente un script de pruebas automatizadas. `npm run build` ejecuta la comprobación de TypeScript y genera la aplicación de producción con Vite; no equivale a desplegarla.

## 8. Configuración de Google Calendar

1. Crear o seleccionar un proyecto en [Google Cloud Console](https://console.cloud.google.com/).
2. Habilitar **Google Calendar API** y configurar la pantalla de consentimiento OAuth.
3. Crear un OAuth Client ID de tipo **Web application**.
4. Añadir como orígenes JavaScript `http://localhost:5173` y el origen exacto del sitio cuando exista.
5. Copiar `.env.example` a `.env.local` y configurar:

   ```dotenv
   VITE_GOOGLE_CLIENT_ID=your-web-oauth-client-id.apps.googleusercontent.com
   ```

6. Reiniciar Vite después de cambiar variables de entorno. Para producción, configurar la misma variable en el entorno de compilación del proveedor de hosting.

El Client ID es configuración pública de navegador. **No incluir un client secret en esta aplicación frontend.** Mientras la pantalla de consentimiento esté en modo de pruebas, las cuentas que vayan a autorizarse deben añadirse como usuarios de prueba.

## 9. Estado del despliegue en la copia revisada

En la carpeta revisada no se encontró configuración de proveedor de hosting ni una canalización de despliegue. La presencia de `dist/` no demuestra que haya una versión remota activa. Confirmar con el desarrollador si existe otro repositorio o entorno de despliegue fuera de esta copia.
