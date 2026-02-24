import EventKit
import Foundation

// Request calendar access
let store = EKEventStore()
let semaphore = DispatchSemaphore(value: 0)
var accessGranted = false

if #available(macOS 14.0, *) {
    store.requestFullAccessToEvents { granted, _ in
        accessGranted = granted
        semaphore.signal()
    }
} else {
    store.requestAccess(to: .event) { granted, _ in
        accessGranted = granted
        semaphore.signal()
    }
}

semaphore.wait()

guard accessGranted else {
    fputs("ERROR:Calendar access denied. Grant access in System Settings > Privacy & Security > Calendars.\n", stderr)
    exit(1)
}

// Parse arguments: <start_iso> <end_iso> [calendar_name]
let args = CommandLine.arguments
guard args.count >= 3 else {
    fputs("Usage: swift calendar-bridge.swift <start_iso> <end_iso> [calendar_name]\n", stderr)
    exit(1)
}

// Date parsing — handle multiple ISO 8601 formats
let fmt1 = ISO8601DateFormatter()
fmt1.formatOptions = [.withInternetDateTime]

let fmt2 = ISO8601DateFormatter()
fmt2.formatOptions = [.withInternetDateTime, .withFractionalSeconds]

let fmt3 = DateFormatter()
fmt3.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
fmt3.timeZone = TimeZone.current

func parseDate(_ s: String) -> Date? {
    fmt1.date(from: s) ?? fmt2.date(from: s) ?? fmt3.date(from: s)
}

guard let startDate = parseDate(args[1]),
      let endDate = parseDate(args[2]) else {
    fputs("ERROR:Cannot parse dates: \(args[1]) \(args[2])\n", stderr)
    exit(1)
}

// Optional calendar filter
var calendars: [EKCalendar]? = nil
if args.count >= 4 {
    let name = args[3]
    let matched = store.calendars(for: .event).filter {
        $0.title.caseInsensitiveCompare(name) == .orderedSame
    }
    if !matched.isEmpty { calendars = matched }
}

// Query events — predicateForEvents properly expands recurring events
let predicate = store.predicateForEvents(withStart: startDate, end: endDate, calendars: calendars)
let events = store.events(matching: predicate)

// Output pipe-delimited lines in local timezone (not UTC)
let outFmt = ISO8601DateFormatter()
outFmt.formatOptions = [.withInternetDateTime]
outFmt.timeZone = TimeZone.current

func safe(_ s: String) -> String {
    s.replacingOccurrences(of: "|", with: " ")
     .replacingOccurrences(of: "\n", with: " ")
     .replacingOccurrences(of: "\r", with: "")
}

for event in events {
    let parts = [
        safe(event.calendar.title),
        safe(event.title ?? ""),
        outFmt.string(from: event.startDate),
        outFmt.string(from: event.endDate),
        safe(event.location ?? ""),
        safe(event.notes ?? ""),
        String(event.isAllDay)
    ]
    print(parts.joined(separator: "|"))
}
