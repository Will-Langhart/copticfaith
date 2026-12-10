import SwiftUI
import WidgetKit

struct FastEntry: TimelineEntry {
    let date: Date
    let fast: String?
    let copticDay: Int
    let copticMonth: String
    let nextFast: (name: String, start: Date)?

    init(date: Date) {
        self.date = date
        fast = CopticCalendar.fast(on: date)
        let coptic = CopticCalendar.copticDate(date)
        copticDay = coptic.day
        copticMonth = coptic.monthName
        nextFast = CopticCalendar.nextSeasonalFast(after: date)
    }

    var copticDateLabel: String { "\(copticDay) \(copticMonth)" }

    var daysUntilNextFast: Int? {
        guard let start = nextFast?.start else { return nil }
        let cal = Calendar.current
        return cal.dateComponents([.day], from: cal.startOfDay(for: date), to: start).day
    }
}

struct FastProvider: TimelineProvider {
    func placeholder(in context: Context) -> FastEntry { FastEntry(date: .now) }

    func getSnapshot(in context: Context, completion: @escaping (FastEntry) -> Void) {
        completion(FastEntry(date: .now))
    }

    /// One entry per local midnight for the next week; the fast only changes at day boundaries.
    func getTimeline(in context: Context, completion: @escaping (Timeline<FastEntry>) -> Void) {
        let cal = Calendar.current
        let today = cal.startOfDay(for: .now)
        let entries = [FastEntry(date: .now)] + (1 ... 7).map {
            FastEntry(date: cal.date(byAdding: .day, value: $0, to: today)!)
        }
        completion(Timeline(entries: entries, policy: .atEnd))
    }
}

private extension Color {
    static let cfBackground = Color(red: 0x0a / 255, green: 0x0e / 255, blue: 0x17 / 255)
    static let cfGold = Color(red: 0xe8 / 255, green: 0xaa / 255, blue: 0x00 / 255)
    static let cfText = Color(red: 0xf5 / 255, green: 0xf0 / 255, blue: 0xe6 / 255)
}

struct FastWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: FastEntry

    var body: some View {
        switch family {
        case .accessoryInline:
            Text(entry.fast ?? "No fast · \(entry.copticDateLabel)")
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Text(entry.copticDateLabel).font(.caption2).foregroundStyle(.secondary)
                Text(entry.fast ?? "No fast today").font(.headline).widgetAccentable()
                if let next = nextFastLabel { Text(next).font(.caption2) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        default:
            homeScreen
        }
    }

    private var homeScreen: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(entry.copticDateLabel.uppercased())
                .font(.caption2.weight(.semibold))
                .tracking(1)
                .foregroundStyle(Color.cfGold)
            Spacer(minLength: 0)
            Text(entry.fast ?? "No fast today")
                .font(.system(family == .systemSmall ? .title3 : .title2, design: .serif).weight(.semibold))
                .foregroundStyle(Color.cfText)
                .minimumScaleFactor(0.7)
                .lineLimit(2)
            if let next = nextFastLabel {
                Text(next)
                    .font(.caption)
                    .foregroundStyle(Color.cfText.opacity(0.65))
                    .lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    private var nextFastLabel: String? {
        guard let next = entry.nextFast, let days = entry.daysUntilNextFast else { return nil }
        let when = days == 1 ? "tomorrow" : "in \(days) days"
        return "\(next.name) begins \(when)"
    }
}

struct FastWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "FastWidget", provider: FastProvider()) { entry in
            FastWidgetView(entry: entry)
                .containerBackground(Color.cfBackground, for: .widget)
        }
        .configurationDisplayName("Today's Fast")
        .description("The Coptic date, today's fast, and the next fasting season.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline])
    }
}

@main
struct FastWidgetBundle: WidgetBundle {
    var body: some Widget { FastWidget() }
}

#Preview(as: .systemSmall) { FastWidget() } timeline: {
    FastEntry(date: .now)
}
