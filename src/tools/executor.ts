import {
  remindersCreate,
  remindersGet,
  remindersComplete,
  remindersUpdate,
  remindersGetLists,
  remindersCreateList,
  remindersDelete,
  remindersMove,
  remindersDeleteList,
} from "./apple-reminders";
import {
  calendarGetCalendars,
  calendarCreateEvent,
  calendarGetEvents,
  calendarUpdateEvent,
  calendarDeleteEvent,
  calendarSearchEvents,
} from "./apple-calendar";
import {
  notesSearch,
  notesRead,
  notesCreate,
  notesAppend,
  notesDelete,
  notesMove,
  notesGetFolders,
  notesOpen,
} from "./obsidian";
import { isConfirmable } from "./confirmable";

type ToolFn = (args: any) => Promise<any>;

const staticTools: Record<string, ToolFn> = {
  reminders_create: remindersCreate,
  reminders_get: remindersGet,
  reminders_complete: remindersComplete,
  reminders_update: remindersUpdate,
  reminders_get_lists: remindersGetLists,
  reminders_create_list: remindersCreateList,
  reminders_delete: remindersDelete,
  reminders_move: remindersMove,
  reminders_delete_list: remindersDeleteList,
  calendar_get_calendars: calendarGetCalendars,
  calendar_create_event: calendarCreateEvent,
  calendar_get_events: calendarGetEvents,
  calendar_update_event: calendarUpdateEvent,
  calendar_delete_event: calendarDeleteEvent,
  calendar_search_events: calendarSearchEvents,
};

const notesTools: Record<string, ToolFn> = {
  notes_search: notesSearch,
  notes_read: notesRead,
  notes_create: notesCreate,
  notes_append: notesAppend,
  notes_delete: notesDelete,
  notes_move: notesMove,
  notes_get_folders: notesGetFolders,
  notes_open: notesOpen,
};

function getToolFn(name: string): ToolFn | undefined {
  // Check static tools first, then conditionally check notes tools
  return staticTools[name] ?? (process.env.OBSIDIAN_VAULT_PATH ? notesTools[name] : undefined);
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  // Confirmable tools must go through the confirmation flow, not direct execution
  if (isConfirmable(name)) {
    return { error: `Tool "${name}" requires confirmation. Use the confirmation flow.` };
  }
  const fn = getToolFn(name);
  if (!fn) {
    return { error: `Unknown tool: ${name}` };
  }
  try {
    return await fn(args);
  } catch (err) {
    return { error: String(err) };
  }
}
