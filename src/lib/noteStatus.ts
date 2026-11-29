import type { Note } from '../types';

export type NotePlanStatus = 'none' | 'upcoming' | 'due' | 'overdue';

/** Status tenggat rencana catatan terhadap tanggal hari ini (YYYY-MM-DD). */
export function computeNoteStatus(note: Note, today: string): NotePlanStatus {
  if (!note.planDate) return 'none';
  if (note.planDate === today) return 'due';
  if (note.planDate < today) return 'overdue';
  return 'upcoming';
}
