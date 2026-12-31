// Compare only the supplied passages, on device. Never download language assets.
import Foundation
import NaturalLanguage

struct Input: Decodable {
    let question: String
    let passages: [String]
}
let input = try JSONDecoder().decode(Input.self, from: FileHandle.standardInput.readDataToEndOfFile())
let lang: NLLanguage = input.question.range(of: "[一-鿿]", options: .regularExpression) == nil ? .english : .simplifiedChinese
guard let model = NLEmbedding.sentenceEmbedding(for: lang),
      let query = model.vector(for: input.question) else { exit(1) }
func norm(_ v: [Double]) -> Double { sqrt(v.reduce(0) { $0 + $1 * $1 }) }
let length = norm(query)
let scores = input.passages.map { text -> Double in
    guard let vector = model.vector(for: text) else { return 0 }
    let denom = length * norm(vector)
    return denom > 0 ? zip(query, vector).reduce(0.0) { $0 + $1.0 * $1.1 } / denom : 0
}
FileHandle.standardOutput.write(try JSONEncoder().encode(scores))
