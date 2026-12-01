export type TimeOfDay = 'morning' | 'afternoon' | 'evening';

export interface FamilyMember {
  id: string;
  name: string;
  color: string;
  avatar: string;
  points: number;
}

export interface Chore {
  id: string;
  title: string;
  memberId: string;
  timeOfDay: TimeOfDay;
  points: number;
  completed: boolean;
  recurring: boolean;
}

export interface Reward {
  id: string;
  title: string;
  costPoints: number;
  icon: string;
  available: boolean;
}

export interface CalendarEvent {
  id: string;
  title: string;
  memberId: string;
  date: string;
  startTime: string;
  endTime: string;
}
export interface BreakfastOption {
  id: string;
  label: string;
  icon: string;
  isDefault?: boolean;
}

export interface BreakfastSelection {
  memberId: string;
  optionId: string;
  targetDate: string; // YYYY-MM-DD
}

export interface DinnerOption {
  id: string;
  label: string;
  icon: string;
}

export type DashboardSection = 'chores' | 'agenda' | 'breakfast' | 'dinner' | 'rewards';

export interface DashboardLayout {
  columns: 1 | 2;
  visible: Record<DashboardSection, boolean>;
  order: DashboardSection[];
}
