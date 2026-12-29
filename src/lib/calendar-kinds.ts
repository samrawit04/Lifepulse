/** Event types shown in the calendar legend (saved per user as "calendar-kinds"). */
export type EventKind = { id: string; label: string; color: string };

export const CALENDAR_KINDS_KEY = "calendar-kinds";

/** Starting types; the user can rename, recolour and add more. */
export const DEFAULT_KINDS: EventKind[] = [
  { id: "meeting", label: "Meeting", color: "#d8b4fe" },
  { id: "admin", label: "Admin Workday", color: "#f5a9e3" },
  { id: "field", label: "Field Workday", color: "#f7d9b0" },
  { id: "celebration", label: "Celebration", color: "#b9f5c4" },
];
