import type { FamilyMember, Chore, Reward, CalendarEvent, BreakfastOption, DinnerOption } from '../types/family';

export const initialMembers: FamilyMember[] = [
  { id: 'm1', name: 'Papá', color: 'bg-blue-500', avatar: '👨🏻', points: 120 },
  { id: 'm2', name: 'Mamá', color: 'bg-emerald-500', avatar: '👩🏻', points: 150 },
  { id: 'm3', name: 'Laura', color: 'bg-purple-500', avatar: '👧🏻', points: 85 },
  { id: 'm4', name: 'Alvaro', color: 'bg-amber-500', avatar: '👦🏻', points: 60 },
];

export const initialChores: Chore[] = [
  { id: 'c1', title: 'Hacer la cama', memberId: 'm3', timeOfDay: 'morning', points: 10, completed: true, recurring: true },
  { id: 'c2', title: 'Lavarse los dientes', memberId: 'm3', timeOfDay: 'morning', points: 5, completed: true, recurring: true },
  { id: 'c3', title: 'Deberes del cole', memberId: 'm3', timeOfDay: 'afternoon', points: 20, completed: false, recurring: true },
  { id: 'c4', title: 'Recoger juguetes', memberId: 'm4', timeOfDay: 'afternoon', points: 15, completed: false, recurring: true },
  { id: 'c5', title: 'Preparar mochila mañana', memberId: 'm4', timeOfDay: 'evening', points: 10, completed: false, recurring: true },
  { id: 'c6', title: 'Poner lavavajillas', memberId: 'm1', timeOfDay: 'evening', points: 15, completed: false, recurring: true },
  { id: 'c7', title: 'Revisar agenda escolar', memberId: 'm2', timeOfDay: 'afternoon', points: 15, completed: true, recurring: true },
];

export const initialRewards: Reward[] = [
  { id: 'r1', title: '30 min extra de tablet/consola', costPoints: 50, icon: '🎮', available: true },
  { id: 'r2', title: 'Elegir la cena del viernes', costPoints: 80, icon: '🍕', available: true },
  { id: 'r3', title: 'Noche de peli y palomitas', costPoints: 100, icon: '🍿', available: true },
  { id: 'r4', title: 'Helado especial el finde', costPoints: 60, icon: '🍦', available: true },
];

export const initialEvents: CalendarEvent[] = [
  { id: 'e1', title: 'Natación', memberId: 'm3', date: 'Hoy', startTime: '17:30', endTime: '18:30' },
  { id: 'e2', title: 'Entrenamiento fútbol', memberId: 'm4', date: 'Hoy', startTime: '18:00', endTime: '19:15' },
  { id: 'e3', title: 'Reunión tutoría', memberId: 'm2', date: 'Hoy', startTime: '16:30', endTime: '17:00' },
];
export const breakfastOptions: BreakfastOption[] = [
  { id: 'b-pavo-queso', label: 'Tostada pavo y queso', icon: '🥪', isDefault: true },
  { id: 'b-queso-mermelada', label: 'Tostada queso y mermelada', icon: '🍓' },
  { id: 'b-cacahuete-miel', label: 'Tostada cacahuete y miel', icon: '🍯' },
  { id: 'b-cacahuete-mermelada', label: 'Tostada cacahuete y mermelada', icon: '🥜' },
  { id: 'b-cereales', label: 'Cereales', icon: '🥣' },
];

export const initialDinnerOptions: DinnerOption[] = [
  { id: 'pasta', label: 'Pasta', icon: '🍝' },
  { id: 'pizza', label: 'Pizza', icon: '🍕' },
  { id: 'chicken', label: 'Pollo', icon: '🍗' },
  { id: 'fish', label: 'Pescado', icon: '🐟' },
  { id: 'vegetables', label: 'Verduras', icon: '🥦' },
  { id: 'soup', label: 'Sopa', icon: '🥣' },
  { id: 'leftovers', label: 'Sobras', icon: '🍲' },
];
