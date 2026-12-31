import AppKit
import ApplicationServices

// Only the explicit selection shortcut invokes AX. Clipboard monitoring is a
// separate, opt-in process, starting at the current pasteboard generation.
let args = CommandLine.arguments
guard args.count == 3,
      let excluded = try? JSONDecoder().decode([String].self, from: Data(args[2].utf8))
else { exit(2) }
let blocked = Set(excluded.map { $0.lowercased() })
let workspace = NSWorkspace.shared

@Sendable func front() -> NSRunningApplication? {
    guard let app = workspace.frontmostApplication, let id = app.bundleIdentifier,
          !blocked.contains(id.lowercased()),
          !blocked.contains((app.localizedName ?? "").lowercased())
    else { return nil }
    return app
}

@Sendable func emit(_ data: [String: String]) {
    guard var blob = try? JSONEncoder().encode(data) else { return }
    blob.append(10)
    FileHandle.standardOutput.write(blob)
}

func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else { return nil }
    return value
}

func parameterized(_ element: AXUIElement, _ name: String, _ parameter: CFTypeRef?) -> CFTypeRef? {
    guard let parameter else { return nil }
    var value: CFTypeRef?
    guard AXUIElementCopyParameterizedAttributeValue(element, name as CFString, parameter, &value) == .success
        else { return nil }
    return value
}

func uiElement(_ value: CFTypeRef?) -> AXUIElement? {
    guard let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
}

func selection(in element: AXUIElement) -> [String: String]? {
    let range = attribute(element, kAXSelectedTextRangeAttribute)
    let marker = attribute(element, kAXSelectedTextMarkerRangeAttribute)
    func nonempty(_ value: CFTypeRef?) -> String? {
        guard let text = value as? String, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            else { return nil }
        return text
    }
    // Web views may expose a selection only through text markers. Never read the
    // entire document or treat the contents of the clipboard as selected text.
    guard let text = nonempty(attribute(element, kAXSelectedTextAttribute))
        ?? nonempty(parameterized(element, kAXStringForTextMarkerRangeParameterizedAttribute, marker))
        ?? nonempty(parameterized(element, kAXStringForRangeParameterizedAttribute, range))
        else { return nil }
    guard text.utf16.count <= 100000 else { return ["error":"long"] }
    var result = ["text":text]
    let bounds = parameterized(element, kAXBoundsForRangeParameterizedAttribute, range)
        ?? parameterized(element, kAXBoundsForTextMarkerRangeParameterizedAttribute, marker)
    var rect = CGRect.zero
    if let bounds, CFGetTypeID(bounds) == AXValueGetTypeID(),
       AXValueGetValue(bounds as! AXValue, .cgRect, &rect), rect.width > 0, rect.height > 0,
       !rect.isInfinite, !rect.isNull {
        result["x"] = String(Double(rect.minX))
        result["y"] = String(Double(rect.minY))
        result["width"] = String(Double(rect.width))
        result["height"] = String(Double(rect.height))
    }
    return result
}

func selectedText() -> [String: String] {
    guard let app = front() else { return ["error":"blocked"] }
    guard AXIsProcessTrusted() else { return ["error":"permission"] }
    let process = AXUIElementCreateApplication(app.processIdentifier)
    AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 0.35)

    // Chrome and Electron lazily enable the web accessibility tree on a role
    // query. Polling AXFocusedUIElement alone can keep returning kAXErrorNoValue.
    _ = attribute(process, kAXRoleAttribute)
    let start = ProcessInfo.processInfo.systemUptime
    for delay in [0.0, 0.035, 0.075, 0.15, 0.30, 0.55, 0.90] {
        let wait = start + delay - ProcessInfo.processInfo.systemUptime
        if wait > 0 { RunLoop.current.run(until: Date(timeIntervalSinceNow: wait)) }
        guard front()?.processIdentifier == app.processIdentifier else { return ["error":"empty"] }
        if ProcessInfo.processInfo.systemUptime - start > 1.2 { break }
        guard var element = uiElement(attribute(process, kAXFocusedUIElementAttribute)) else { continue }
        // A focused link or static span may delegate its selection to the web area.
        // Stay on the focus path and never walk out of a text field.
        for _ in 0..<8 {
            if attribute(element, kAXSubroleAttribute) as? String == kAXSecureTextFieldSubrole {
                return ["error":"blocked"]
            }
            if var result = selection(in: element) {
                guard front()?.processIdentifier == app.processIdentifier,
                      attribute(process, kAXFrontmostAttribute) as? Bool != false
                    else { return ["error":"empty"] }
                result["origin"] = app.localizedName ?? "划词"
                return result
            }
            guard let role = attribute(element, kAXRoleAttribute) as? String,
                  ["AXStaticText", "AXLink", "AXHeading", "AXParagraph", "AXGroup"].contains(role),
                  let parent = uiElement(attribute(element, kAXParentAttribute))
                else { break }
            element = parent
        }
    }
    return ["error":"empty"]
}

if args[1] == "selection" {
    emit(selectedText())
    exit(0)
}
guard args[1] == "watch" else { exit(2) }
let board = NSPasteboard.general
var generation = board.changeCount
let hiddenTypes = Set(["org.nspasteboard.ConcealedType", "org.nspasteboard.TransientType",
    "org.nspasteboard.AutoGeneratedType", "com.agilebits.onepassword", "com.typeit4me.clipping",
    "de.petermaurer.TransientPasteboardType", "com.apple.is-remote-clipboard"])
func poll() {
    let next = board.changeCount
    guard next != generation else { return }
    generation = next
    guard let app = front(), let types = board.types,
          hiddenTypes.isDisjoint(with: types.map { $0.rawValue }),
          !types.contains(.fileURL) else { return }
    var data = ["origin":app.localizedName ?? "剪贴板"]
    if let value = board.string(forType: .string), !value.isEmpty {
        guard value.utf16.count <= 100000 else { return }
        data["text"] = value
    } else if let png = board.data(forType: .png), png.count <= 5 * 1024 * 1024 {
        data["image"] = "data:image/png;base64," + png.base64EncodedString()
    } else { return }
    guard board.changeCount == next, front()?.processIdentifier == app.processIdentifier else { return }
    emit(data)
}
// Discard changes made during app switches, including the interval after
// leaving an excluded application before the next poll.
let observer = workspace.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification,
    object: nil, queue: .main) { _ in generation = board.changeCount }
emit(["status":"ready"])
let parent = getppid()
Timer.scheduledTimer(withTimeInterval: 0.35, repeats: true) { _ in
    if getppid() != parent || parent == 1 { exit(0) }
    autoreleasepool { poll() }
}
RunLoop.main.run()
