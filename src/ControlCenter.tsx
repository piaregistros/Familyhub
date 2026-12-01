import { useState, type FormEvent } from 'react';
import type {
  BreakfastOption,
  CalendarEvent,
  Chore,
  DashboardLayout,
  DashboardSection,
  DinnerOption,
  FamilyMember,
  Reward,
  TimeOfDay,
} from './types/family';

type EditableOption = { id: string; label: string; icon: string };

interface ControlCenterProps {
  members: FamilyMember[];
  onMembersChange: (members: FamilyMember[]) => void;
  chores: Chore[];
  onChoresChange: (chores: Chore[]) => void;
  breakfastOptions: BreakfastOption[];
  onBreakfastOptionsChange: (options: BreakfastOption[]) => void;
  dinnerOptions: DinnerOption[];
  onDinnerOptionsChange: (options: DinnerOption[]) => void;
  rewards: Reward[];
  onRewardsChange: (rewards: Reward[]) => void;
  events: CalendarEvent[];
  onEventsChange: (events: CalendarEvent[]) => void;
  layout: DashboardLayout;
  onLayoutChange: (layout: DashboardLayout) => void;
}

const sectionLabels: Record<DashboardSection, string> = {
  chores: 'Rutinas',
  agenda: 'Agenda familiar',
  breakfast: 'Desayunos',
  dinner: 'Cenas de la semana',
  rewards: 'Recompensas',
};

const timeLabels: Record<TimeOfDay, string> = {
  morning: 'Mañana (05:00–09:00)',
  afternoon: 'Tarde',
  evening: 'Noche',
};

function createId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function OptionManager<T extends EditableOption>({
  title,
  description,
  options,
  onChange,
  createOption,
}: {
  title: string;
  description: string;
  options: T[];
  onChange: (options: T[]) => void;
  createOption: (option: EditableOption) => T;
}) {
  const [label, setLabel] = useState('');
  const [icon, setIcon] = useState('');

  const addOption = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanLabel = label.trim();
    const cleanIcon = icon.trim();
    if (!cleanLabel || !cleanIcon) return;
    onChange([...options, createOption({ id: createId('option'), label: cleanLabel, icon: cleanIcon })]);
    setLabel('');
    setIcon('');
  };

  return (
    <section className="config-card">
      <div className="config-card-heading">
        <div><h3>{title}</h3><p>{description}</p></div>
        <span className="config-count">{options.length}</span>
      </div>
      <div className="config-items">
        {options.map((option) => (
          <div className="config-item option-config-item" key={option.id}>
            <label className="config-field icon-field">
              <span>Icono</span>
              <input
                aria-label={`Icono de ${option.label}`}
                value={option.icon}
                maxLength={8}
                onChange={(event) => onChange(options.map((item) =>
                  item.id === option.id ? { ...item, icon: event.target.value } : item,
                ))}
              />
            </label>
            <label className="config-field grow-field">
              <span>Nombre</span>
              <input
                value={option.label}
                onChange={(event) => onChange(options.map((item) =>
                  item.id === option.id ? { ...item, label: event.target.value } : item,
                ))}
              />
            </label>
            <button
              className="config-delete"
              type="button"
              onClick={() => onChange(options.filter((item) => item.id !== option.id))}
              aria-label={`Eliminar ${option.label}`}
            >Eliminar</button>
          </div>
        ))}
        {options.length === 0 && <p className="config-empty">Aún no hay opciones.</p>}
      </div>
      <form className="config-add-form" onSubmit={addOption}>
        <label className="config-field icon-field"><span>Icono</span><input value={icon} maxLength={8} onChange={(event) => setIcon(event.target.value)} placeholder="🍽️" required /></label>
        <label className="config-field grow-field"><span>Nueva opción</span><input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Nombre de la opción" required /></label>
        <button className="config-add" type="submit">Añadir</button>
      </form>
    </section>
  );
}

export default function ControlCenter(props: ControlCenterProps) {
  const {
    members, onMembersChange, chores, onChoresChange,
    breakfastOptions, onBreakfastOptionsChange, dinnerOptions, onDinnerOptionsChange,
    rewards, onRewardsChange, events, onEventsChange, layout, onLayoutChange,
  } = props;
  const [newChore, setNewChore] = useState({
    title: '', memberId: members[0]?.id ?? '', timeOfDay: 'morning' as TimeOfDay, points: 10, recurring: true,
  });
  const [newReward, setNewReward] = useState({ title: '', icon: '', costPoints: 50 });
  const [newEvent, setNewEvent] = useState({
    title: '', memberId: members[0]?.id ?? '', date: 'Hoy', startTime: '17:00', endTime: '18:00',
  });

  const addChore = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = newChore.title.trim();
    if (!title || !newChore.memberId) return;
    onChoresChange([...chores, {
      id: createId('chore'), title, memberId: newChore.memberId,
      timeOfDay: newChore.timeOfDay, points: Math.max(0, newChore.points),
      completed: false, recurring: newChore.recurring,
    }]);
    setNewChore((current) => ({ ...current, title: '' }));
  };

  const addReward = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = newReward.title.trim();
    if (!title || !newReward.icon.trim()) return;
    onRewardsChange([...rewards, {
      id: createId('reward'), title, icon: newReward.icon.trim(),
      costPoints: Math.max(0, newReward.costPoints), available: true,
    }]);
    setNewReward({ title: '', icon: '', costPoints: 50 });
  };

  const addEvent = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = newEvent.title.trim();
    if (!title || !newEvent.memberId) return;
    onEventsChange([...events, { id: createId('event'), ...newEvent, title }]);
    setNewEvent((current) => ({ ...current, title: '' }));
  };

  const updateLayout = (next: Partial<DashboardLayout>) => onLayoutChange({ ...layout, ...next });
  const moveSection = (section: DashboardSection, direction: -1 | 1) => {
    const currentIndex = layout.order.indexOf(section);
    const targetIndex = currentIndex + direction;
    if (targetIndex < 0 || targetIndex >= layout.order.length) return;
    const order = [...layout.order];
    [order[currentIndex], order[targetIndex]] = [order[targetIndex], order[currentIndex]];
    updateLayout({ order });
  };

  return (
    <section className="control-center" aria-labelledby="config-title">
      <div className="config-intro">
        <p className="eyebrow">AJUSTES DE FAMILY HUB</p>
        <h1 id="config-title">Centro de control</h1>
        <p>Personaliza las rutinas, opciones, recompensas y la distribución del panel. Los cambios se guardan automáticamente en este dispositivo.</p>
      </div>

      <section className="config-card">
        <div className="config-card-heading">
          <div><h3>Familia</h3><p>Edita los nombres y avatares que aparecen por toda la aplicación.</p></div>
        </div>
        <div className="config-items">
          {members.map((member) => (
            <div className="config-item" key={member.id}>
              <label className="config-field icon-field"><span>Avatar</span><input value={member.avatar} maxLength={8} onChange={(event) => onMembersChange(members.map((item) => item.id === member.id ? { ...item, avatar: event.target.value } : item))} /></label>
              <label className="config-field grow-field"><span>Nombre</span><input value={member.name} onChange={(event) => onMembersChange(members.map((item) => item.id === member.id ? { ...item, name: event.target.value } : item))} /></label>
              <span className="config-points">⭐ {member.points} puntos</span>
            </div>
          ))}
        </div>
      </section>

      <section className="config-card">
        <div className="config-card-heading">
          <div><h3>Rutinas y tareas</h3><p>Asigna cada tarea a Laura o Álvaro y elige su bloque, puntos y recurrencia.</p></div>
          <span className="config-count">{chores.length}</span>
        </div>
        <div className="config-items">
          {chores.map((chore) => (
            <div className="config-item chore-config-item" key={chore.id}>
              <label className="config-field grow-field"><span>Tarea</span><input value={chore.title} onChange={(event) => onChoresChange(chores.map((item) => item.id === chore.id ? { ...item, title: event.target.value } : item))} /></label>
              <label className="config-field"><span>Miembro</span><select value={chore.memberId} onChange={(event) => onChoresChange(chores.map((item) => item.id === chore.id ? { ...item, memberId: event.target.value } : item))}>{members.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}</select></label>
              <label className="config-field"><span>Bloque</span><select value={chore.timeOfDay} onChange={(event) => onChoresChange(chores.map((item) => item.id === chore.id ? { ...item, timeOfDay: event.target.value as TimeOfDay } : item))}>{Object.entries(timeLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
              <label className="config-field number-field"><span>Puntos</span><input type="number" min="0" value={chore.points} onChange={(event) => onChoresChange(chores.map((item) => item.id === chore.id ? { ...item, points: Math.max(0, Number(event.target.value)) } : item))} /></label>
              <label className="config-check"><input type="checkbox" checked={chore.recurring} onChange={(event) => onChoresChange(chores.map((item) => item.id === chore.id ? { ...item, recurring: event.target.checked } : item))} /> Recurrente</label>
              <button className="config-delete" type="button" onClick={() => onChoresChange(chores.filter((item) => item.id !== chore.id))} aria-label={`Eliminar tarea ${chore.title}`}>Eliminar</button>
            </div>
          ))}
        </div>
        <form className="config-add-form chore-add-form" onSubmit={addChore}>
          <label className="config-field grow-field"><span>Nueva tarea</span><input value={newChore.title} onChange={(event) => setNewChore({ ...newChore, title: event.target.value })} placeholder="Ej. Preparar la mochila" required /></label>
          <label className="config-field"><span>Miembro</span><select value={newChore.memberId} onChange={(event) => setNewChore({ ...newChore, memberId: event.target.value })} required>{members.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}</select></label>
          <label className="config-field"><span>Bloque</span><select value={newChore.timeOfDay} onChange={(event) => setNewChore({ ...newChore, timeOfDay: event.target.value as TimeOfDay })}>{Object.entries(timeLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
          <label className="config-field number-field"><span>Puntos</span><input type="number" min="0" value={newChore.points} onChange={(event) => setNewChore({ ...newChore, points: Number(event.target.value) })} /></label>
          <label className="config-check"><input type="checkbox" checked={newChore.recurring} onChange={(event) => setNewChore({ ...newChore, recurring: event.target.checked })} /> Recurrente</label>
          <button className="config-add" type="submit" disabled={!members.length}>Añadir tarea</button>
        </form>
      </section>

      <OptionManager
        title="Opciones de desayuno"
        description="Gestiona las opciones que pueden elegir Laura y Álvaro."
        options={breakfastOptions}
        onChange={onBreakfastOptionsChange}
        createOption={(option) => option}
      />
      <OptionManager
        title="Opciones de cena"
        description="Estas opciones aparecen en el plan semanal de cenas."
        options={dinnerOptions}
        onChange={onDinnerOptionsChange}
        createOption={(option) => option}
      />

      <section className="config-card">
        <div className="config-card-heading">
          <div><h3>Recompensas</h3><p>Edita el catálogo y el coste en puntos.</p></div>
          <span className="config-count">{rewards.length}</span>
        </div>
        <div className="config-items">
          {rewards.map((reward) => (
            <div className="config-item" key={reward.id}>
              <label className="config-field icon-field"><span>Icono</span><input value={reward.icon} maxLength={8} onChange={(event) => onRewardsChange(rewards.map((item) => item.id === reward.id ? { ...item, icon: event.target.value } : item))} /></label>
              <label className="config-field grow-field"><span>Recompensa</span><input value={reward.title} onChange={(event) => onRewardsChange(rewards.map((item) => item.id === reward.id ? { ...item, title: event.target.value } : item))} /></label>
              <label className="config-field number-field"><span>Coste en puntos</span><input type="number" min="0" value={reward.costPoints} onChange={(event) => onRewardsChange(rewards.map((item) => item.id === reward.id ? { ...item, costPoints: Math.max(0, Number(event.target.value)) } : item))} /></label>
              <button className="config-delete" type="button" onClick={() => onRewardsChange(rewards.filter((item) => item.id !== reward.id))} aria-label={`Eliminar recompensa ${reward.title}`}>Eliminar</button>
            </div>
          ))}
        </div>
        <form className="config-add-form" onSubmit={addReward}>
          <label className="config-field icon-field"><span>Icono</span><input value={newReward.icon} maxLength={8} onChange={(event) => setNewReward({ ...newReward, icon: event.target.value })} placeholder="🎁" required /></label>
          <label className="config-field grow-field"><span>Nueva recompensa</span><input value={newReward.title} onChange={(event) => setNewReward({ ...newReward, title: event.target.value })} placeholder="Nombre" required /></label>
          <label className="config-field number-field"><span>Coste</span><input type="number" min="0" value={newReward.costPoints} onChange={(event) => setNewReward({ ...newReward, costPoints: Number(event.target.value) })} /></label>
          <button className="config-add" type="submit">Añadir</button>
        </form>
      </section>

      <section className="config-card">
        <div className="config-card-heading">
          <div><h3>Agenda familiar</h3><p>Administra los eventos que aparecen en la agenda.</p></div>
          <span className="config-count">{events.length}</span>
        </div>
        <div className="config-items">
          {events.map((item) => (
            <div className="config-item event-config-item" key={item.id}>
              <label className="config-field grow-field"><span>Evento</span><input value={item.title} onChange={(event) => onEventsChange(events.map((entry) => entry.id === item.id ? { ...entry, title: event.target.value } : entry))} /></label>
              <label className="config-field"><span>Miembro</span><select value={item.memberId} onChange={(event) => onEventsChange(events.map((entry) => entry.id === item.id ? { ...entry, memberId: event.target.value } : entry))}>{members.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}</select></label>
              <label className="config-field"><span>Día</span><input value={item.date} onChange={(event) => onEventsChange(events.map((entry) => entry.id === item.id ? { ...entry, date: event.target.value } : entry))} /></label>
              <label className="config-field time-field"><span>Inicio</span><input type="time" value={item.startTime} onChange={(event) => onEventsChange(events.map((entry) => entry.id === item.id ? { ...entry, startTime: event.target.value } : entry))} /></label>
              <label className="config-field time-field"><span>Fin</span><input type="time" value={item.endTime} onChange={(event) => onEventsChange(events.map((entry) => entry.id === item.id ? { ...entry, endTime: event.target.value } : entry))} /></label>
              <button className="config-delete" type="button" onClick={() => onEventsChange(events.filter((entry) => entry.id !== item.id))} aria-label={`Eliminar evento ${item.title}`}>Eliminar</button>
            </div>
          ))}
        </div>
        <form className="config-add-form event-add-form" onSubmit={addEvent}>
          <label className="config-field grow-field"><span>Nuevo evento</span><input value={newEvent.title} onChange={(event) => setNewEvent({ ...newEvent, title: event.target.value })} placeholder="Ej. Natación" required /></label>
          <label className="config-field"><span>Miembro</span><select value={newEvent.memberId} onChange={(event) => setNewEvent({ ...newEvent, memberId: event.target.value })} required>{members.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}</select></label>
          <label className="config-field"><span>Día</span><input value={newEvent.date} onChange={(event) => setNewEvent({ ...newEvent, date: event.target.value })} /></label>
          <label className="config-field time-field"><span>Inicio</span><input type="time" value={newEvent.startTime} onChange={(event) => setNewEvent({ ...newEvent, startTime: event.target.value })} /></label>
          <label className="config-field time-field"><span>Fin</span><input type="time" value={newEvent.endTime} onChange={(event) => setNewEvent({ ...newEvent, endTime: event.target.value })} /></label>
          <button className="config-add" type="submit" disabled={!members.length}>Añadir evento</button>
        </form>
      </section>

      <section className="config-card">
        <div className="config-card-heading">
          <div><h3>Distribución del resumen</h3><p>Elige columnas, oculta paneles y usa las flechas para reordenarlos.</p></div>
        </div>
        <label className="config-field column-setting"><span>Columnas</span><select value={layout.columns} onChange={(event) => updateLayout({ columns: Number(event.target.value) as 1 | 2 })}><option value={2}>Dos columnas</option><option value={1}>Una columna</option></select></label>
        <div className="layout-sections">
          {layout.order.map((section, index) => (
            <div className="layout-section-row" key={section}>
              <label className="config-check">
                <input type="checkbox" checked={layout.visible[section]} onChange={(event) => updateLayout({ visible: { ...layout.visible, [section]: event.target.checked } })} />
                <span>{sectionLabels[section]}</span>
              </label>
              <div className="layout-move-actions">
                <button type="button" onClick={() => moveSection(section, -1)} disabled={index === 0} aria-label={`Mover ${sectionLabels[section]} arriba`}>↑</button>
                <button type="button" onClick={() => moveSection(section, 1)} disabled={index === layout.order.length - 1} aria-label={`Mover ${sectionLabels[section]} abajo`}>↓</button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </section>
  );
}
