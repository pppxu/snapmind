import Foundation
import CoreGraphics

let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
let rects = windows.compactMap { item -> [String: CGFloat]? in
  guard item[kCGWindowLayer as String] as? Int == 0,
        let info = item[kCGWindowBounds as String] as? [String: Any],
        let rect = CGRect(dictionaryRepresentation: info as CFDictionary),
        rect.width > 60, rect.height > 40 else { return nil }
  return ["x":rect.minX, "y":rect.minY, "w":rect.width, "h":rect.height]
}
FileHandle.standardOutput.write(try JSONEncoder().encode(rects))
