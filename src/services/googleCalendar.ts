export interface GoogleCalendarEvent {
  id: string;
  title: string;
  /** AAAA-MM-DD. Si startTime está vacío, es un evento de todo el día. */
  date: string;
  startTime: string;
  endTime: string;
}

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (options?: { prompt?: string }) => void;
}

interface GoogleCalendarApi {
  accounts: {
    oauth2: {
      initTokenClient: (options: {
        client_id: string;
        scope: string;
        callback: (response: GoogleTokenResponse) => void;
        error_callback: (error: { type: string; message?: string }) => void;
      }) => GoogleTokenClient;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleCalendarApi;
  }
}

interface GoogleApiEvent {
  id?: string;
  summary?: string;
  status?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
}

interface GoogleApiEventList {
  items?: GoogleApiEvent[];
  nextPageToken?: string;
  error?: { message?: string };
}

const googleIdentityScript = 'https://accounts.google.com/gsi/client';
const calendarScope = 'https://www.googleapis.com/auth/calendar.events.readonly';
let identityScriptPromise: Promise<void> | undefined;

function loadGoogleIdentityServices(): Promise<void> {
  if (window.google?.accounts.oauth2) return Promise.resolve();
  if (identityScriptPromise) return identityScriptPromise;

  const pendingScript = new Promise<void>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(`script[src="${googleIdentityScript}"]`);
    const script = existingScript ?? document.createElement('script');

    const handleLoad = () => {
      if (window.google?.accounts.oauth2) {
        resolve();
      } else {
        reject(new Error('Google Identity Services se cargó, pero no está disponible.'));
      }
    };
    const handleError = () => {
      script.remove();
      reject(new Error('No se pudo cargar Google Identity Services.'));
    };

    script.addEventListener('load', handleLoad, { once: true });
    script.addEventListener('error', handleError, { once: true });
    if (!existingScript) {
      script.src = googleIdentityScript;
      script.async = true;
      script.defer = true;
      document.head.append(script);
    }
  }).catch((error: unknown) => {
    identityScriptPromise = undefined;
    throw error;
  });

  identityScriptPromise = pendingScript;
  return pendingScript;
}

export async function requestGoogleCalendarAccessToken(clientId: string): Promise<string> {
  await loadGoogleIdentityServices();
  const google = window.google;
  if (!google) throw new Error('Google Identity Services no está disponible.');

  return new Promise((resolve, reject) => {
    const tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: calendarScope,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description ?? response.error ?? 'Google no devolvió un token de acceso.'));
          return;
        }
        resolve(response.access_token);
      },
      error_callback: (error) => reject(new Error(error.message ?? `Error de autorización de Google: ${error.type}`)),
    });
    tokenClient.requestAccessToken({ prompt: '' });
  });
}

function localRangeBounds(desde: string, hasta: string) {
  const [a1, m1, d1] = desde.split('-').map(Number);
  const [a2, m2, d2] = hasta.split('-').map(Number);
  const start = new Date(a1, m1 - 1, d1);
  const end = new Date(a2, m2 - 1, d2 + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

function formatLocalTime(value: string) {
  return new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value));
}

function localDateKey(value: string) {
  const date = new Date(value);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Eventos del calendario principal entre dos fechas AAAA-MM-DD (incluidas). Solo lectura. */
export async function fetchGoogleCalendarEvents(
  accessToken: string,
  desde: string,
  hasta: string,
): Promise<GoogleCalendarEvent[]> {
  const bounds = localRangeBounds(desde, hasta);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const events: GoogleApiEvent[] = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams({
      timeMin: bounds.start,
      timeMax: bounds.end,
      timeZone,
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '2500',
      fields: 'items(id,summary,status,start(date,dateTime),end(date,dateTime)),nextPageToken',
    });
    if (pageToken) params.set('pageToken', pageToken);

    const response = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const result = await response.json() as GoogleApiEventList;

    if (!response.ok) {
      throw new Error(result.error?.message ?? `Google Calendar respondió con el estado ${response.status}.`);
    }

    events.push(...(result.items ?? []));
    pageToken = result.nextPageToken;
  } while (pageToken);

  return events.flatMap((event) => {
    if (!event.id || event.status === 'cancelled' || !event.start || !event.end) return [];
    const title = event.summary?.trim() || 'Evento sin título';
    if (event.start.date) {
      return [{ id: `google-${event.id}`, title, date: event.start.date, startTime: '', endTime: '' }];
    }
    const startDateTime = event.start.dateTime;
    const endDateTime = event.end.dateTime;
    if (!startDateTime || !endDateTime) return [];
    return [{
      id: `google-${event.id}`,
      title,
      date: localDateKey(startDateTime),
      startTime: formatLocalTime(startDateTime),
      endTime: formatLocalTime(endDateTime),
    }];
  });
}
