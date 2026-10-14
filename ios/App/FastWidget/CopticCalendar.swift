import Foundation

/// Swift port of src/data/pascha.js, src/data/fasts.js and gregorianToCoptic
/// in src/data/saints.js. Keep the two in sync — scripts/verify-coptic-calendar.sh
/// diffs this against the JS for every day across several years.
enum CopticCalendar {
    static let monthNames = [
        "Tout", "Baba", "Hatour", "Kiahk", "Tobi", "Amshir", "Baramhat",
        "Baramouda", "Bashans", "Ba'ouna", "Abib", "Misra", "Nasi",
    ]

    private static var gregorian: Calendar {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = .current
        return cal
    }

    /// Whole days since 1970-01-01 for the local calendar date of `date`.
    private static func epochDay(_ date: Date) -> Int {
        let c = gregorian.dateComponents([.year, .month, .day], from: date)
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(identifier: "UTC")!
        let midnight = utc.date(from: DateComponents(year: c.year, month: c.month, day: c.day))!
        return Int((midnight.timeIntervalSince1970 / 86400).rounded())
    }

    private static func floorDiv(_ a: Int, _ b: Int) -> Int {
        Int((Double(a) / Double(b)).rounded(.down))
    }

    /// Gregorian date (local midnight) of Coptic Pascha for a Gregorian year.
    static func pascha(year: Int) -> Date {
        let a = year % 4, b = year % 7, c = year % 19
        let d = (19 * c + 15) % 30
        let e = (2 * a + 4 * b - d + 34) % 7
        let month = (d + e + 114) / 31
        let day = (d + e + 114) % 31 + 1
        let offset = year / 100 - year / 400 - 2
        // DateComponents normalises day overflow into the next month, like JS Date.
        return gregorian.date(from: DateComponents(year: year, month: month, day: day + offset))!
    }

    /// Whole days from Pascha (of the same Gregorian year) to `date`. Negative = before.
    static func daysFromPascha(_ date: Date) -> Int {
        let year = gregorian.component(.year, from: date)
        return epochDay(date) - epochDay(pascha(year: year))
    }

    /// Coptic month (1–13) and day for a Gregorian date.
    static func copticDate(_ date: Date) -> (month: Int, day: Int, monthName: String) {
        let copticEpoch = 103605 // R.D. of 1 Tout, year 1 A.M.
        let rd = epochDay(date) + 719163
        func fixedFromCoptic(_ y: Int, _ m: Int, _ d: Int) -> Int {
            copticEpoch - 1 + 365 * (y - 1) + floorDiv(y, 4) + 30 * (m - 1) + d
        }
        let year = floorDiv(4 * (rd - copticEpoch) + 1463, 1461)
        let month = floorDiv(rd - fixedFromCoptic(year, 1, 1), 30) + 1
        let day = rd + 1 - fixedFromCoptic(year, month, 1)
        return (month, day, monthNames[month - 1])
    }

    /// Name of the fast observed on `date`, or nil if it is not a fasting day.
    static func fast(on date: Date) -> String? {
        let p = daysFromPascha(date)
        let (month, day, _) = copticDate(date)

        // Moveable fasts
        if (-69 ... -67).contains(p) { return "Jonah's Fast" }
        if (-55 ... -8).contains(p) { return "Great Lent" }
        if (-7 ... -1).contains(p) { return "Holy Week" }
        if (0 ... 49).contains(p) { return nil } // Holy Fifty Days
        if p >= 50, month == 9 || month == 10 || (month == 11 && day <= 4) { return "Apostles' Fast" }

        // Fixed fasts
        if (month == 3 && day >= 16) || (month == 4 && day <= 28) { return "Nativity Fast" }
        if month == 5 && day == 10 { return "Paramoun of Theophany" }
        if month == 12 && day <= 15 { return "Fast of the Virgin" }

        // Weekly fasts — not kept on the feasts of Nativity or Theophany
        let isNativityOrTheophany = (month == 4 && day == 29) || (month == 5 && day == 11)
        if !isNativityOrTheophany {
            switch gregorian.component(.weekday, from: date) {
            case 4: return "Wednesday Fast"
            case 6: return "Friday Fast"
            default: break
            }
        }
        return nil
    }

    /// The next day after `date` that begins a seasonal (non-weekly) fast.
    static func nextSeasonalFast(after date: Date) -> (name: String, start: Date)? {
        var previous = fast(on: date)
        for offset in 1 ... 400 {
            let day = gregorian.date(byAdding: .day, value: offset, to: gregorian.startOfDay(for: date))!
            let name = fast(on: day)
            if let name, name != previous, !name.hasSuffix("day Fast") { return (name, day) }
            previous = name
        }
        return nil
    }
}
