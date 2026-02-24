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

type ToolFn = (args: any) => Promise<any>;

const toolMap: Record<string, ToolFn> = {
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

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const fn = toolMap[name];
  if (!fn) {
    return { error: `Unknown tool: ${name}` };
  }
  try {
    return await fn(args);
  } catch (err) {
    return { error: String(err) };
  }
}
