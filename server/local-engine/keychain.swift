import Foundation
import Security

// Key material is passed only through pipes. Each account belongs to one saved profile.
guard CommandLine.arguments.count == 3 else { exit(1) }
let query: [String: Any] = [
  kSecClass as String: kSecClassGenericPassword,
  kSecAttrService as String: "SnapMind API",
  kSecAttrAccount as String: CommandLine.arguments[2],
  kSecAttrSynchronizable as String: false
]
switch CommandLine.arguments[1] {
case "read":
  var value: CFTypeRef?
  var request = query
  request[kSecReturnData as String] = true
  guard SecItemCopyMatching(request as CFDictionary, &value) == errSecSuccess,
        let data = value as? Data else { exit(2) }
  FileHandle.standardOutput.write(data)
case "add":
  var item = query
  item[kSecValueData as String] = FileHandle.standardInput.readDataToEndOfFile()
  guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { exit(3) }
case "delete":
  let status = SecItemDelete(query as CFDictionary)
  guard status == errSecSuccess || status == errSecItemNotFound else { exit(4) }
default: exit(1)
}
