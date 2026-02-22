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
