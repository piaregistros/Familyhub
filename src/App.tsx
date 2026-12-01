import { useEffect, useState } from 'react';
import {
  breakfastOptions as initialBreakfastOptions,
  initialDinnerOptions,
  initialChores,
  initialEvents,
  initialMembers,
  initialRewards,
} from './data/mockData';
import ControlCenter from './ControlCenter';
import type {
  BreakfastOption,
  CalendarEvent,
  Chore,
  DashboardLayout,
  DinnerOption,
  FamilyMember,
  Reward,
} from './types/family';
import {
  fetchTodayGoogleCalendarEvents,
  requestGoogleCalendarAccessToken,
  type GoogleCalendarEvent,
} from './services/googleCalendar';
import './App.css';

type Notice = { message: string; kind: 'success' | 'error' } | null;

function readStored<T>(key: string, fallback: T): T {
  try {
    const stored = localStorage.getItem(key);
    return stored ? (JSON.parse(stored) as T) : fallback;
  } catch {
    return fallback;
  }
}

const weekDays = [
  { id: 'mon', label: 'Lun' },
  { id: 'tue', label: 'Mar' },
  { id: 'wed', label: 'Mié' },
  { id: 'thu', label: 'Jue' },
  { id: 'fri', label: 'Vie' },
  { id: 'sat', label: 'Sáb' },
  { id: 'sun', label: 'Dom' },
];

const initialDashboardLayout: DashboardLayout = {
  columns: 2,
  visible: { chores: true, agenda: true, breakfast: true, dinner: true, rewards: true },
  order: ['chores', 'agenda', 'breakfast', 'dinner', 'rewards'],
};
const googleCalendarClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '';

const getLocalDateKey = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export default function App() {
  const [members, setMembers] = useState<FamilyMember[]>(() => readStored('familyHub_members', initialMembers));
  const [chores, setChores] = useState<Chore[]>(() => {
    const storedChores = readStored('familyHub_chores', initialChores);
    const todayKey = getLocalDateKey();
    if (localStorage.getItem('familyHub_last_routine_reset') === todayKey) return storedChores;
    localStorage.setItem('familyHub_last_routine_reset', todayKey);
    return storedChores.map((chore) => (chore.recurring ? { ...chore, completed: false } : chore));
  });
  const [rewards, setRewards] = useState<Reward[]>(() => readStored('familyHub_rewards', initialRewards));
  const [events, setEvents] = useState<CalendarEvent[]>(() => readStored('familyHub_events', initialEvents));
  const [googleCalendarEvents, setGoogleCalendarEvents] = useState<GoogleCalendarEvent[]>([]);
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(null);
  const [googleCalendarStatus, setGoogleCalendarStatus] = useState<'disconnected' | 'loading' | 'connected' | 'error'>('disconnected');
  const [googleCalendarError, setGoogleCalendarError] = useState('');
  const [googleSyncSequence, setGoogleSyncSequence] = useState(0);
  const [breakfastOptions, setBreakfastOptions] = useState<BreakfastOption[]>(() =>
    readStored('familyHub_breakfast_options', initialBreakfastOptions),
  );
  const [dinnerOptions, setDinnerOptions] = useState<DinnerOption[]>(() =>
    readStored('familyHub_dinner_options', initialDinnerOptions),
  );
  const [layout, setLayout] = useState<DashboardLayout>(() =>
    readStored('familyHub_dashboard_layout', initialDashboardLayout),
  );
  const [activeView, setActiveView] = useState<'dashboard' | 'config'>('dashboard');
  const [selectedMemberId, setSelectedMemberId] = useState('todos');
  const defaultBreakfastId = breakfastOptions.find((option) => option.isDefault)?.id ?? breakfastOptions[0]?.id ?? '';
  const initialDefaultBreakfastId = initialBreakfastOptions.find((option) => option.isDefault)?.id ?? initialBreakfastOptions[0]?.id ?? '';
  const [breakfastSelections, setBreakfastSelections] = useState<Record<'m3' | 'm4', string>>(() =>
    readStored('familyHub_breakfast_selections', {
      m3: defaultBreakfastId,
      m4: defaultBreakfastId,
    }),
  );
  const [dinnerPlan, setDinnerPlan] = useState<Record<string, string>>(() =>
    readStored('familyHub_dinner_plan', {}),
  );
  const [selectedDinnerDay, setSelectedDinnerDay] = useState(() => {
    const dayIndex = (new Date().getDay() + 6) % 7;
    return weekDays[dayIndex].id;
  });
  const [notice, setNotice] = useState<Notice>(null);
  const [clock, setClock] = useState(() => new Date());
  const todayKey = getLocalDateKey(clock);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const hour = clock.getHours();
  const activeRoutineBlock = hour >= 5 && hour < 9 ? 'morning' : 'day-evening';
  const activeRoutineLabel = activeRoutineBlock === 'morning'
    ? 'Rutinas de la mañana'
    : 'Rutinas de la tarde y noche';

  const routinesMatchActiveBlock = (chore: Chore) =>
    activeRoutineBlock === 'morning'
      ? chore.timeOfDay === 'morning'
      : chore.timeOfDay === 'afternoon' || chore.timeOfDay === 'evening';

  useEffect(() => {
    localStorage.setItem('familyHub_members', JSON.stringify(members));
  }, [members]);

  useEffect(() => {
    localStorage.setItem('familyHub_chores', JSON.stringify(chores));
  }, [chores]);

  useEffect(() => {
    localStorage.setItem('familyHub_rewards', JSON.stringify(rewards));
  }, [rewards]);

  useEffect(() => {
    localStorage.setItem('familyHub_events', JSON.stringify(events));
  }, [events]);

  useEffect(() => {
    localStorage.setItem('familyHub_breakfast_options', JSON.stringify(breakfastOptions));
  }, [breakfastOptions]);

  useEffect(() => {
    localStorage.setItem('familyHub_dinner_options', JSON.stringify(dinnerOptions));
  }, [dinnerOptions]);

  useEffect(() => {
    localStorage.setItem('familyHub_dashboard_layout', JSON.stringify(layout));
  }, [layout]);

  useEffect(() => {
    localStorage.setItem('familyHub_breakfast_selections', JSON.stringify(breakfastSelections));
  }, [breakfastSelections]);

  useEffect(() => {
    localStorage.setItem('familyHub_dinner_plan', JSON.stringify(dinnerPlan));
  }, [dinnerPlan]);

  useEffect(() => {
    if (!googleAccessToken) return;
    let active = true;

    fetchTodayGoogleCalendarEvents(googleAccessToken, new Date())
      .then((todayEvents) => {
        if (!active) return;
        setGoogleCalendarEvents(todayEvents);
        setGoogleCalendarStatus('connected');
        setGoogleCalendarError('');
      })
      .catch((error: unknown) => {
        if (!active) return;
        setGoogleCalendarEvents([]);
        setGoogleCalendarStatus('error');
        setGoogleCalendarError(error instanceof Error ? error.message : 'No se pudo sincronizar Google Calendar.');
      });

    return () => {
      active = false;
    };
  }, [googleAccessToken, googleSyncSequence, todayKey]);

  const selectedMember = members.find((member) => member.id === selectedMemberId);
  const visibleChores = chores.filter(
    (chore) => selectedMemberId === 'todos' || chore.memberId === selectedMemberId,
  );
  const completedCount = visibleChores.filter((chore) => chore.completed).length;
  const totalPoints = members.reduce((sum, member) => sum + member.points, 0);
  const today = new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());
  const agendaItems = [
    ...events
      .filter((event) => selectedMemberId === 'todos' || event.memberId === selectedMemberId)
      .map((event) => ({
        ...event,
        source: 'Family Hub' as const,
        owner: members.find((member) => member.id === event.memberId)?.name ?? 'Familia',
      })),
    ...googleCalendarEvents.map((event) => ({
      ...event,
      source: 'Google Calendar' as const,
      owner: 'Google Calendar',
    })),
  ].sort((a, b) => {
    const timeA = a.startTime === 'Todo el día' ? '00:00' : a.startTime;
    const timeB = b.startTime === 'Todo el día' ? '00:00' : b.startTime;
    return timeA.localeCompare(timeB);
  });

  const toggleChore = (chore: Chore) => {
    const nextCompleted = !chore.completed;
    const pointChange = nextCompleted ? chore.points : -chore.points;

    setChores((current) =>
      current.map((item) => (item.id === chore.id ? { ...item, completed: nextCompleted } : item)),
    );
    setMembers((current) =>
      current.map((member) =>
        member.id === chore.memberId
          ? { ...member, points: Math.max(0, member.points + pointChange) }
          : member,
      ),
    );
    setNotice({
      message: nextCompleted ? `¡${chore.points} puntos ganados!` : 'Tarea marcada como pendiente.',
      kind: 'success',
    });
  };

  const updateChores = (nextChores: Chore[]) => {
    const nextById = new Map(nextChores.map((chore) => [chore.id, chore]));
    const pointAdjustments = new Map<string, number>();
    const addAdjustment = (memberId: string, amount: number) => {
      pointAdjustments.set(memberId, (pointAdjustments.get(memberId) ?? 0) + amount);
    };

    chores.filter((chore) => chore.completed).forEach((previous) => {
      const next = nextById.get(previous.id);
      if (!next) {
        addAdjustment(previous.memberId, -previous.points);
      } else if (next.completed) {
        addAdjustment(previous.memberId, -previous.points);
        addAdjustment(next.memberId, next.points);
      }
    });

    setMembers((current) =>
      current.map((member) => ({
        ...member,
        points: Math.max(0, member.points + (pointAdjustments.get(member.id) ?? 0)),
      })),
    );
    setChores(nextChores);
  };

  const redeemReward = (reward: Reward) => {
    if (!reward.available) return;

    const recipient =
      selectedMemberId === 'todos'
        ? members.find((member) => member.points >= reward.costPoints)
        : members.find(
            (member) => member.id === selectedMemberId && member.points >= reward.costPoints,
          );

    if (!recipient) {
      setNotice({ message: 'No hay suficientes puntos para canjear esta recompensa.', kind: 'error' });
      return;
    }

    setMembers((current) =>
      current.map((member) =>
        member.id === recipient.id
          ? { ...member, points: member.points - reward.costPoints }
          : member,
      ),
    );
    setRewards((current) =>
      current.map((item) => (item.id === reward.id ? { ...item, available: false } : item)),
    );
    setNotice({ message: `${recipient.name} ha canjeado «${reward.title}».`, kind: 'success' });
  };

  const setChildBreakfast = (memberId: 'm3' | 'm4', optionId: string) => {
    setBreakfastSelections((current) => ({ ...current, [memberId]: optionId }));
  };

  const updateBreakfastOptions = (options: BreakfastOption[]) => {
    setBreakfastOptions(options);
    const validIds = new Set(options.map((option) => option.id));
    const fallbackId = options.find((option) => option.isDefault)?.id ?? options[0]?.id ?? '';
    setBreakfastSelections((current) => ({
      m3: validIds.has(current.m3) ? current.m3 : fallbackId,
      m4: validIds.has(current.m4) ? current.m4 : fallbackId,
    }));
  };

  const updateDinnerOptions = (options: DinnerOption[]) => {
    setDinnerOptions(options);
    const validIds = new Set(options.map((option) => option.id));
    setDinnerPlan((current) =>
      Object.fromEntries(Object.entries(current).filter(([, optionId]) => validIds.has(optionId))),
    );
  };

  const setDinner = (optionId: string) => {
    setDinnerPlan((current) => ({ ...current, [selectedDinnerDay]: optionId }));
  };

  const resetData = () => {
    if (!window.confirm('¿Quieres restablecer los datos de ejemplo?')) return;
    setMembers(initialMembers);
    setChores(initialChores);
    setRewards(initialRewards);
    setEvents(initialEvents);
    setBreakfastOptions(initialBreakfastOptions);
    setDinnerOptions(initialDinnerOptions);
    setLayout(initialDashboardLayout);
    setBreakfastSelections({ m3: initialDefaultBreakfastId, m4: initialDefaultBreakfastId });
    setDinnerPlan({});
    setSelectedMemberId('todos');
    setNotice({ message: 'Datos restablecidos.', kind: 'success' });
  };

  const resetDailyRoutines = () => {
    if (!window.confirm('¿Quieres reiniciar las rutinas recurrentes de hoy? Los puntos acumulados se conservarán.')) return;
    setChores((current) =>
      current.map((chore) => (chore.recurring ? { ...chore, completed: false } : chore)),
    );
    localStorage.setItem('familyHub_last_routine_reset', getLocalDateKey());
    setNotice({ message: 'Rutinas diarias reiniciadas. Los puntos se conservaron.', kind: 'success' });
  };

  const connectGoogleCalendar = async () => {
    if (!googleCalendarClientId) {
      setGoogleCalendarStatus('error');
      setGoogleCalendarError('Falta configurar VITE_GOOGLE_CLIENT_ID. Consulta las instrucciones de configuración.');
      return;
    }

    setGoogleCalendarStatus('loading');
    setGoogleCalendarError('');
    try {
      const accessToken = await requestGoogleCalendarAccessToken(googleCalendarClientId);
      setGoogleAccessToken(accessToken);
      setGoogleSyncSequence((current) => current + 1);
    } catch (error) {
      setGoogleCalendarStatus('error');
      setGoogleCalendarError(error instanceof Error ? error.message : 'No se pudo sincronizar Google Calendar.');
    }
  };

  const disconnectGoogleCalendar = () => {
    setGoogleAccessToken(null);
    setGoogleCalendarEvents([]);
    setGoogleAccessToken(null);
    setGoogleCalendarStatus('disconnected');
    setGoogleCalendarError('');
  };

  return (
    <main className="family-app">
      <header className="topbar">
        <a className="brand" href="#inicio" aria-label="Family Hub, inicio">
          <span className="brand-mark">🏡</span>
          <span>family<span className="brand-accent">hub</span></span>
        </a>
        <nav className="main-nav" aria-label="Navegación principal">
          <button className={`nav-link ${activeView === 'dashboard' ? 'active' : ''}`} type="button" onClick={() => setActiveView('dashboard')}>Resumen</button>
          {activeView === 'dashboard' && <>
            <a className="nav-link" href="#rutinas">Rutinas</a>
            <a className="nav-link" href="#agenda">Agenda</a>
            <a className="nav-link" href="#recompensas">Recompensas</a>
          </>}
          <button className={`nav-link config-nav-link ${activeView === 'config' ? 'active' : ''}`} type="button" onClick={() => setActiveView('config')}>⚙ Config</button>
        </nav>
        {activeView === 'dashboard' && <button className="reset-button" type="button" onClick={resetData} title="Restablecer datos">
          ↻ <span>Restablecer</span>
        </button>}
      </header>

      {activeView === 'dashboard' ? (
      <div className="page-content" id="inicio">
        <section className="welcome-row">
          <div>
            <p className="eyebrow">{today}</p>
            <h1>¡Hola, familia! <span aria-hidden="true">👋</span></h1>
            <p className="welcome-copy">Un día estupendo para ayudarnos y sumar puntos.</p>
          </div>
          <div className="progress-card">
            <span className="progress-icon">✨</span>
            <div>
              <strong>{completedCount} <span>/ {visibleChores.length}</span></strong>
              <small>tareas completadas</small>
            </div>
          </div>
        </section>

        {notice && (
          <div className={`notice ${notice.kind}`} role="status">
            <span>{notice.kind === 'success' ? '✓' : '!'}</span> {notice.message}
            <button type="button" aria-label="Cerrar aviso" onClick={() => setNotice(null)}>×</button>
          </div>
        )}

        <section className="family-section" aria-labelledby="family-title">
          <div className="section-heading compact-heading">
            <div>
              <p className="eyebrow">VISTA FAMILIAR</p>
              <h2 id="family-title">¿Quién está en casa?</h2>
            </div>
            <span className="points-total">🏆 {totalPoints} puntos en familia</span>
          </div>
          <div className="member-list">
            <button
              type="button"
              className={`member-card all-members ${selectedMemberId === 'todos' ? 'selected' : ''}`}
              onClick={() => setSelectedMemberId('todos')}
              aria-pressed={selectedMemberId === 'todos'}
            >
              <span className="all-avatar">👨‍👩‍👧‍👦</span>
              <span className="member-details"><strong>Todos</strong><small>La familia</small></span>
            </button>
            {members.map((member) => (
              <button
                type="button"
                className={`member-card ${selectedMemberId === member.id ? 'selected' : ''}`}
                key={member.id}
                onClick={() => setSelectedMemberId(member.id)}
                aria-pressed={selectedMemberId === member.id}
              >
                <span className={`member-avatar ${member.color}`}>{member.avatar}</span>
                <span className="member-details"><strong>{member.name}</strong><small>⭐ {member.points} puntos</small></span>
              </button>
            ))}
          </div>
        </section>

        <div className={`dashboard-layout columns-${layout.columns}`}>
        <div className="dashboard-grid">
          <section className="panel chores-panel" id="rutinas" aria-labelledby="chores-title" hidden={!layout.visible.chores} style={{ order: layout.order.indexOf('chores') }}>
            <div className="section-heading">
              <div>
                <p className="eyebrow">PEQUEÑOS LOGROS · {activeRoutineBlock === 'morning' ? '05:00–09:00' : '13:00–04:59'}</p>
                <h2 id="chores-title">{activeRoutineLabel}</h2>
              </div>
              <div className="routine-actions">
                <button className="daily-reset-button" type="button" onClick={resetDailyRoutines}>
                  ↻ Reiniciar hoy
                </button>
                <span className="count-badge">{completedCount}/{visibleChores.length}</span>
              </div>
            </div>
            <div className="chore-groups">
              {(['m3', 'm4'] as const)
                .filter((memberId) => selectedMemberId === 'todos' || selectedMemberId === memberId)
                .map((memberId) => {
                  const child = members.find((member) => member.id === memberId);
                  const childChores = visibleChores.filter(
                    (chore) => chore.memberId === memberId && routinesMatchActiveBlock(chore),
                  );
                  const completedChildChores = childChores.filter((chore) => chore.completed).length;
                  const childProgress = childChores.length
                    ? Math.round((completedChildChores / childChores.length) * 100)
                    : 0;

                  return (
                    <div className="child-routine-block" key={memberId}>
                      <div className="routine-heading">
                        <h3>
                          <span>{child?.avatar}</span>
                          {child?.name}
                        </h3>
                        <span className="routine-label">
                          {activeRoutineBlock === 'morning' ? 'Listo para salir' : 'Después del cole / Antes de dormir'}
                        </span>
                        <span className="routine-progress-text">
                          {completedChildChores}/{childChores.length}
                        </span>
                      </div>
                      <div className="routine-progress" aria-label={`${activeRoutineLabel}: ${childProgress}% completado`}>
                        <span style={{ width: `${childProgress}%` }} />
                      </div>

                      {childChores.length === 0 ? (
                        <p className="empty-note">No hay tareas en este bloque.</p>
                      ) : (
                        <ul className="chore-list">
                          {childChores.map((chore) => (
                            <li className={`chore-item ${chore.completed ? 'is-complete' : ''}`} key={chore.id}>
                              <button
                                type="button"
                                className="chore-toggle"
                                onClick={() => toggleChore(chore)}
                                aria-label={`${chore.completed ? 'Marcar pendiente' : 'Completar'}: ${chore.title}`}
                                aria-pressed={chore.completed}
                              >
                                {chore.completed ? '✓' : ''}
                              </button>
                              <span className="chore-text">
                                <strong>{chore.title}</strong>
                                <small>{child?.name}</small>
                              </span>
                              <span className="chore-points">+{chore.points} pts</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
            </div>
          </section>

          <aside className="side-column">
            <section className="panel agenda-panel" id="agenda" aria-labelledby="agenda-title" hidden={!layout.visible.agenda} style={{ order: layout.order.indexOf('agenda') }}>
              <div className="section-heading">
                <div>
                  <p className="eyebrow">NO LO OLVIDÉIS</p>
                  <h2 id="agenda-title">Agenda familiar</h2>
                </div>
                <span className="heading-emoji" aria-hidden="true">📅</span>
              </div>
              <div className="calendar-sync">
                <div className={`calendar-sync-status ${googleCalendarStatus}`} role="status">
                  <span className="calendar-status-dot" />
                  <span>
                    {googleCalendarStatus === 'connected'
                      ? 'Google Calendar conectado'
                      : googleCalendarStatus === 'loading'
                        ? 'Cargando agenda de Google…'
                        : googleCalendarStatus === 'error'
                          ? 'No se pudo conectar Google Calendar'
                          : 'Google Calendar desconectado'}
                  </span>
                </div>
                <div className="calendar-sync-actions">
                  <button
                    className="calendar-action"
                    type="button"
                    onClick={connectGoogleCalendar}
                    disabled={googleCalendarStatus === 'loading' || !googleCalendarClientId}
                  >
                    {googleCalendarStatus === 'connected' ? 'Actualizar' : 'Conectar Google'}
                  </button>
                  {googleAccessToken && (
                    <button className="calendar-disconnect" type="button" onClick={disconnectGoogleCalendar}>
                      Desconectar
                    </button>
                  )}
                </div>
                {!googleCalendarClientId && googleCalendarStatus === 'disconnected' && (
                  <p className="calendar-sync-help">
                    Para activarlo, configura <code>VITE_GOOGLE_CLIENT_ID</code>. Consulta el README.
                  </p>
                )}
                {googleCalendarError && <p className="calendar-sync-error" role="alert">{googleCalendarError}</p>}
                <p className="calendar-sync-caption">Solo lectura · Calendario principal · Eventos de hoy</p>
              </div>
              <ul className="event-list">
                {agendaItems.map((event) => (
                  <li className="event-item" key={event.id}>
                    <span className="event-time">{event.startTime}</span>
                    <span className={`event-marker ${event.source === 'Google Calendar' ? 'google-event-marker' : ''}`} />
                    <span className="event-info">
                      <strong>{event.title}</strong>
                      <small>{event.owner} · {event.date}{event.endTime ? ` · ${event.startTime}–${event.endTime}` : ''}</small>
                      <span className={`event-source ${event.source === 'Google Calendar' ? 'google-event-source' : ''}`}>{event.source}</span>
                    </span>
                  </li>
                ))}
                {agendaItems.length === 0 && <li className="empty-note">No hay eventos para mostrar hoy.</li>}
              </ul>
            </section>

            <section className="panel breakfast-panel" aria-labelledby="breakfast-title" hidden={!layout.visible.breakfast} style={{ order: layout.order.indexOf('breakfast') }}>
              <div className="section-heading">
                <div>
                  <p className="eyebrow">EMPEZAR CON ENERGÍA</p>
                  <h2 id="breakfast-title">Desayuno de hoy</h2>
                </div>
                <span className="heading-emoji" aria-hidden="true">🍽️</span>
              </div>

              {(['m3', 'm4'] as const)
                .filter((memberId) => selectedMemberId === 'todos' || selectedMemberId === memberId)
                .map((memberId) => {
                  const child = members.find((member) => member.id === memberId);
                  const selectedBreakfastId = breakfastSelections[memberId];

                  return (
                    <div className="child-breakfast" key={memberId}>
                      <h3 className="child-breakfast-title">
                        <span>{child?.avatar}</span>
                        <span>{child?.name}</span>
                      </h3>
                      <div className="breakfast-options">
                        {breakfastOptions.map((option) => (
                          <button
                            className={`breakfast-option ${selectedBreakfastId === option.id ? 'chosen' : ''}`}
                            type="button"
                            key={option.id}
                            onClick={() => setChildBreakfast(memberId, option.id)}
                            aria-pressed={selectedBreakfastId === option.id}
                          >
                            <span>{option.icon}</span><strong>{option.label}</strong>
                            {selectedBreakfastId === option.id && <span className="chosen-check">✓</span>}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}

              {selectedMemberId !== 'todos' && selectedMemberId !== 'm3' && selectedMemberId !== 'm4' && (
                <p className="empty-note">Selecciona a Laura o Álvaro para elegir su desayuno.</p>
              )}
            </section>

            <section className="panel dinner-panel" aria-labelledby="dinner-title" hidden={!layout.visible.dinner} style={{ order: layout.order.indexOf('dinner') }}>
              <div className="section-heading">
                <div>
                  <p className="eyebrow">SIN PREGUNTAS REPETIDAS</p>
                  <h2 id="dinner-title">Cenas de la semana</h2>
                </div>
                <span className="heading-emoji" aria-hidden="true">🍽️</span>
              </div>

              <div className="week-days" role="tablist" aria-label="Días de la semana">
                {weekDays.map((day) => {
                  const plannedDinner = dinnerOptions.find((option) => option.id === dinnerPlan[day.id]);
                  return (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={selectedDinnerDay === day.id}
                      className={`week-day ${selectedDinnerDay === day.id ? 'selected' : ''}`}
                      key={day.id}
                      onClick={() => setSelectedDinnerDay(day.id)}
                    >
                      <span>{day.label}</span>
                      <strong>{plannedDinner?.icon ?? '+'}</strong>
                    </button>
                  );
                })}
              </div>

              <div className="dinner-options">
                {dinnerOptions.map((option) => (
                  <button
                    type="button"
                    key={option.id}
                    className={`dinner-option ${dinnerPlan[selectedDinnerDay] === option.id ? 'chosen' : ''}`}
                    onClick={() => setDinner(option.id)}
                    aria-pressed={dinnerPlan[selectedDinnerDay] === option.id}
                  >
                    <span>{option.icon}</span>
                    <small>{option.label}</small>
                  </button>
                ))}
              </div>
            </section>
          </aside>
        </div>

        <section className="panel rewards-panel" id="recompensas" aria-labelledby="rewards-title" hidden={!layout.visible.rewards} style={{ order: layout.order.indexOf('rewards') }}>
          <div className="section-heading">
            <div>
              <p className="eyebrow">¡OS LO HABÉIS GANADO!</p>
              <h2 id="rewards-title">Tienda de recompensas</h2>
            </div>
            {selectedMember && <span className="points-total">⭐ {selectedMember.points} puntos de {selectedMember.name}</span>}
          </div>
          <div className="reward-grid">
            {rewards.map((reward) => {
              const canAfford = selectedMember
                ? selectedMember.points >= reward.costPoints
                : members.some((member) => member.points >= reward.costPoints);
              return (
                <article className={`reward-card ${!reward.available ? 'redeemed' : ''}`} key={reward.id}>
                  <span className="reward-icon">{reward.icon}</span>
                  <h3>{reward.title}</h3>
                  <p>⭐ {reward.costPoints} puntos</p>
                  <button
                    type="button"
                    className="redeem-button"
                    disabled={!reward.available || !canAfford}
                    onClick={() => redeemReward(reward)}
                  >
                    {!reward.available ? 'Canjeada' : canAfford ? 'Canjear' : 'Faltan puntos'}
                  </button>
                </article>
              );
            })}
          </div>
        </section>
        </div>

        <footer className="app-footer">Hecho con cariño para la familia <span aria-hidden="true">💛</span></footer>
      </div>
      ) : (
        <div className="page-content config-page">
          {notice && (
            <div className={`notice ${notice.kind}`} role="status">
              <span>{notice.kind === 'success' ? '✓' : '!'}</span> {notice.message}
              <button type="button" aria-label="Cerrar aviso" onClick={() => setNotice(null)}>×</button>
            </div>
          )}
          <ControlCenter
            members={members}
            onMembersChange={setMembers}
            chores={chores}
            onChoresChange={updateChores}
            breakfastOptions={breakfastOptions}
            onBreakfastOptionsChange={updateBreakfastOptions}
            dinnerOptions={dinnerOptions}
            onDinnerOptionsChange={updateDinnerOptions}
            rewards={rewards}
            onRewardsChange={setRewards}
            events={events}
            onEventsChange={setEvents}
            layout={layout}
            onLayoutChange={setLayout}
          />
        </div>
      )}
    </main>
  );
}
