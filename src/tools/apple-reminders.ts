interface ReminderResult {
  status: string;
  title?: string;
  message?: string;
}

interface RemindersListResult {
  reminders: Array<{
    list: string;
    title: string;
    due_date: string;
    priority: string;
    notes: string;
  }>;
  count: number;
}

interface ListsResult {
  lists: string[];
}

async function runAppleScript(script: string): Promise<string> {
  const proc = Bun.spawn(["osascript", "-e", script], {
    stdout: "pipe",
    stderr: "pipe",
  });

  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  const exitCode = await proc.exited;

  if (exitCode !== 0) {
    throw new Error(`AppleScript error: ${stderr.trim()}`);
  }

  return stdout.trim();
}

function formatDateForAppleScript(isoDate: string): string {
  const dt = new Date(isoDate);
  // AppleScript expects: "February 25, 2025 3:00:00 PM"
  return dt.toLocaleString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
}

// Escape double quotes in strings for AppleScript
function esc(str: string): string {
  return str.replace(/"/g, '\\"');
}

// Shared fuzzy-match helper: fetches all incomplete reminder names and returns
// either the single match or an error ReminderResult.
async function fuzzyMatchReminder(
  query: string,
): Promise<{ match: string } | ReminderResult> {
  const fetchScript = `
    tell application "Reminders"
      set output to ""
      repeat with l in lists
        set theReminders to (reminders in l whose completed is false)
        repeat with r in theReminders
          set output to output & name of r & linefeed
        end repeat
      end repeat
      return output
    end tell
  `;

  const allNames = (await runAppleScript(fetchScript))
    .split("\n")
    .filter((n) => n.trim());

  const q = query.toLowerCase();
  const matches = allNames.filter((n) => n.toLowerCase().includes(q));

  if (matches.length === 0) {
    return {
      status: "error",
      message: `No incomplete reminder matching '${query}'`,
    };
  }
  if (matches.length > 1) {
    return {
      status: "error",
      message: `Multiple reminders match '${query}': ${matches.join(", ")}. Be more specific.`,
    };
  }

  return { match: matches[0]! };
}

export async function remindersCreate(args: {
  title: string;
  list_name?: string;
  due_date?: string;
  notes?: string;
  priority?: number;
}): Promise<ReminderResult> {
  const props: string[] = [`name:"${esc(args.title)}"`];
  if (args.notes) props.push(`body:"${esc(args.notes)}"`);
  if (args.priority) props.push(`priority:${args.priority}`);

  const target = args.list_name
    ? `list "${esc(args.list_name)}"`
    : "default list";

  let script = `
    tell application "Reminders"
      set newReminder to make new reminder in ${target} \u00ac
        with properties {${props.join(", ")}}
  `;

  if (args.due_date) {
    const dateStr = formatDateForAppleScript(args.due_date);
    script += `
      set due date of newReminder to date "${dateStr}"
    `;
  }

  script += `
      return name of newReminder
    end tell
  `;

  const result = await runAppleScript(script);
  return { status: "created", title: result };
}

export async function remindersGet(args: {
  list_name?: string;
  completed?: boolean;
}): Promise<RemindersListResult> {
  const completedFilter = args.completed ? "true" : "false";

  const script = args.list_name
    ? `
    tell application "Reminders"
      set output to ""
      set theReminders to (reminders in list "${esc(args.list_name)}" \u00ac
        whose completed is ${completedFilter})
      repeat with r in theReminders
        set dueStr to ""
        try
          set dueStr to due date of r as string
        end try
        set notesStr to ""
        try
          set notesStr to body of r
        end try
        set output to output & "${esc(args.list_name)}" & "|" \u00ac
          & name of r & "|" \u00ac
          & dueStr & "|" \u00ac
          & priority of r & "|" \u00ac
          & notesStr & linefeed
      end repeat
      return output
    end tell
  `
    : `
    tell application "Reminders"
      set output to ""
      repeat with l in lists
        set listName to name of l
        set theReminders to (reminders in l \u00ac
          whose completed is ${completedFilter})
        repeat with r in theReminders
          set dueStr to ""
          try
            set dueStr to due date of r as string
          end try
          set notesStr to ""
          try
            set notesStr to body of r
          end try
          set output to output & listName & "|" \u00ac
            & name of r & "|" \u00ac
            & dueStr & "|" \u00ac
            & priority of r & "|" \u00ac
            & notesStr & linefeed
        end repeat
      end repeat
      return output
    end tell
  `;

  const result = await runAppleScript(script);
  const reminders = result
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => {
      const [list = "", title = "", due_date = "", priority = "", notes = ""] =
        line.split("|");
      return {
        list: list.trim(),
        title: title.trim(),
        due_date: due_date.trim(),
        priority: priority.trim(),
        notes: notes.trim(),
      };
    });

  return { reminders, count: reminders.length };
}

export async function remindersComplete(args: {
  title: string;
}): Promise<ReminderResult> {
  const result = await fuzzyMatchReminder(args.title);
  if (!("match" in result)) return result;

  const exactName = result.match;
  const completeScript = `
    tell application "Reminders"
      set theReminders to (reminders whose name is "${esc(exactName)}" \u00ac
        and completed is false)
      if (count of theReminders) > 0 then
        set completed of item 1 of theReminders to true
        return name of item 1 of theReminders
      else
        return "NOT_FOUND"
      end if
    end tell
  `;

  const name = await runAppleScript(completeScript);
  if (name === "NOT_FOUND") {
    return {
      status: "error",
      message: `No incomplete reminder matching '${args.title}'`,
    };
  }
  return { status: "completed", title: name };
}

export async function remindersUpdate(args: {
  title: string;
  new_title?: string;
  due_date?: string;
  notes?: string;
  priority?: number;
}): Promise<ReminderResult> {
  const result = await fuzzyMatchReminder(args.title);
  if (!("match" in result)) return result;

  const exactName = result.match;
  const updates: string[] = [];
  if (args.new_title)
    updates.push(`set name of target to "${esc(args.new_title)}"`);
  if (args.notes) updates.push(`set body of target to "${esc(args.notes)}"`);
  if (args.priority !== undefined)
    updates.push(`set priority of target to ${args.priority}`);
  if (args.due_date) {
    const dateStr = formatDateForAppleScript(args.due_date);
    updates.push(`set due date of target to date "${dateStr}"`);
  }

  const updateScript = `
    tell application "Reminders"
      set theReminders to (reminders whose name is "${esc(exactName)}" \u00ac
        and completed is false)
      if (count of theReminders) > 0 then
        set target to item 1 of theReminders
        ${updates.join("\n        ")}
        return name of target
      else
        return "NOT_FOUND"
      end if
    end tell
  `;

  const name = await runAppleScript(updateScript);
  if (name === "NOT_FOUND") {
    return { status: "error", message: `No reminder matching '${args.title}'` };
  }
  return { status: "updated", title: name };
}

export async function remindersGetLists(): Promise<ListsResult> {
  const script = `
    tell application "Reminders"
      set output to ""
      repeat with l in lists
        set output to output & name of l & linefeed
      end repeat
      return output
    end tell
  `;

  const result = await runAppleScript(script);
  const lists = result.split("\n").filter((l) => l.trim());
  return { lists };
}

export async function remindersCreateList(args: {
  name: string;
}): Promise<ReminderResult> {
  const { lists } = await remindersGetLists();
  const duplicate = lists.find(
    (l) => l.toLowerCase() === args.name.toLowerCase(),
  );
  if (duplicate) {
    return {
      status: "error",
      message: `A list named '${duplicate}' already exists`,
    };
  }

  const script = `
    tell application "Reminders"
      make new list with properties {name:"${esc(args.name)}"}
      return "${esc(args.name)}"
    end tell
  `;

  const result = await runAppleScript(script);
  return { status: "created", title: result };
}

export async function remindersDelete(args: {
  title: string;
}): Promise<ReminderResult> {
  const result = await fuzzyMatchReminder(args.title);
  if (!("match" in result)) return result;

  const exactName = result.match;
  const deleteScript = `
    tell application "Reminders"
      set theReminders to (reminders whose name is "${esc(exactName)}" \u00ac
        and completed is false)
      if (count of theReminders) > 0 then
        set theName to name of item 1 of theReminders
        delete item 1 of theReminders
        return theName
      else
        return "NOT_FOUND"
      end if
    end tell
  `;

  const name = await runAppleScript(deleteScript);
  if (name === "NOT_FOUND") {
    return {
      status: "error",
      message: `No incomplete reminder matching '${args.title}'`,
    };
  }
  return { status: "deleted", title: name };
}

export async function remindersMove(args: {
  title: string;
  to_list: string;
}): Promise<ReminderResult> {
  // Validate target list exists
  const { lists } = await remindersGetLists();
  const targetList = lists.find(
    (l) => l.toLowerCase() === args.to_list.toLowerCase(),
  );
  if (!targetList) {
    return {
      status: "error",
      message: `List '${args.to_list}' not found. Available lists: ${lists.join(", ")}`,
    };
  }

  // Fuzzy match the reminder
  const result = await fuzzyMatchReminder(args.title);
  if (!("match" in result)) return result;

  const exactName = result.match;
  const moveScript = `
    tell application "Reminders"
      set theReminders to (reminders whose name is "${esc(exactName)}" \u00ac
        and completed is false)
      if (count of theReminders) > 0 then
        move item 1 of theReminders to list "${esc(targetList)}"
        return name of item 1 of theReminders
      else
        return "NOT_FOUND"
      end if
    end tell
  `;

  const name = await runAppleScript(moveScript);
  if (name === "NOT_FOUND") {
    return {
      status: "error",
      message: `No incomplete reminder matching '${args.title}'`,
    };
  }
  return { status: "moved", title: name, message: `Moved to '${targetList}'` };
}

export async function remindersDeleteList(args: {
  name: string;
}): Promise<ReminderResult> {
  // Validate list exists
  const { lists } = await remindersGetLists();
  const targetList = lists.find(
    (l) => l.toLowerCase() === args.name.toLowerCase(),
  );
  if (!targetList) {
    return {
      status: "error",
      message: `List '${args.name}' not found. Available lists: ${lists.join(", ")}`,
    };
  }

  // Count reminders in the list for the warning message
  const countScript = `
    tell application "Reminders"
      return count of reminders in list "${esc(targetList)}"
    end tell
  `;
  const countStr = await runAppleScript(countScript);
  const count = parseInt(countStr, 10) || 0;

  const deleteScript = `
    tell application "Reminders"
      try
        delete list "${esc(targetList)}"
        return "OK"
      on error errMsg
        return "ERROR:" & errMsg
      end try
    end tell
  `;

  const result = await runAppleScript(deleteScript);
  if (result.startsWith("ERROR:")) {
    return {
      status: "error",
      message: `Failed to delete list '${targetList}': ${result.slice(6)}`,
    };
  }

  const warning =
    count > 0 ? ` (${count} reminder${count === 1 ? "" : "s"} deleted)` : "";
  return {
    status: "deleted",
    title: targetList,
    message: `List '${targetList}' deleted${warning}`,
  };
}
