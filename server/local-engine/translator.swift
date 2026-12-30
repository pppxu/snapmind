// 本地翻译引擎（macOS）：Vision OCR 识别图片文字 + Translation 框架翻译
// 用法: translator <imagePath> <targetBCP47>
// 输出: stdout 打印一行 JSON { text, translation, error }
import Foundation
import Vision
import AppKit
import NaturalLanguage
import Translation

struct ErrInfo: Codable {
  let code: String
  let message: String
}

struct Block: Codable {
  let text: String
  let x, y, w, h: Double
  var translation: String?
}

struct Output: Codable {
  var blocks: [Block]? = nil
  let text: String?
  let translation: String?
  let error: ErrInfo?
}

func emit(_ out: Output) -> Never {
  let encoder = JSONEncoder()
  encoder.outputFormatting = [.sortedKeys]
  if let data = try? encoder.encode(out), let s = String(data: data, encoding: .utf8) {
    print(s)
  } else {
    print("{\"error\":{\"code\":\"internal\",\"message\":\"encode failed\"}}")
  }
  exit(0)
}

func ocr(cgImage: CGImage) -> [Block] {
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = .accurate
  request.recognitionLanguages = ["zh-Hans", "zh-Hant", "en-US", "ja-JP", "ko-KR"]
  request.usesLanguageCorrection = true
  let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
  do {
    try handler.perform([request])
  } catch {
    emit(Output(text: nil, translation: nil, error: ErrInfo(code: "ocr", message: "系统文字识别失败")))
  }
  return (request.results ?? []).compactMap { observation in
    guard let text = observation.topCandidates(1).first?.string else { return nil }
    let box = observation.boundingBox
    return Block(text: text, x: box.minX, y: 1 - box.maxY, w: box.width, h: box.height)
  }
}

// 字符集启发式：短文本/代码标识符时系统语言检测不可靠（会把驼峰词猜成小语种），
// 按字符集兜底：假名→ja、谚文→ko、汉字→zh-Hans、拉丁字母→en
func heuristicLanguage(for text: String) -> String? {
  var kana = 0, hangul = 0, cjk = 0, latin = 0
  for u in text.unicodeScalars {
    switch u.value {
    case 0x3040...0x30FF, 0x31F0...0x31FF: kana += 1
    case 0xAC00...0xD7AF, 0x1100...0x11FF, 0x3130...0x318F: hangul += 1
    case 0x4E00...0x9FFF, 0x3400...0x4DBF: cjk += 1
    case 0x0041...0x005A, 0x0061...0x007A: latin += 1
    default: break
    }
  }
  if kana > 0 { return "ja" }
  if hangul > 0 { return "ko" }
  if cjk > 0 { return "zh-Hans" }
  if latin > 0 { return "en" }
  return nil
}

@main
struct Translator {
  static func main() async {
    let args = CommandLine.arguments
    guard args.count >= 3 else {
      emit(Output(text: nil, translation: nil, error: ErrInfo(code: "bad_args", message: "usage: translator <image> <targetBCP47>")))
    }
    let imagePath = args[1]
    let targetId = args[2]

    guard let img = NSImage(contentsOfFile: imagePath),
          let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
      emit(Output(text: nil, translation: nil, error: ErrInfo(code: "image_load_failed", message: "无法读取图片")))
    }

    var blocks = ocr(cgImage: cg)
    let text = blocks.map { $0.text }.joined(separator: "\n")
    if targetId == "ocr" {
      emit(Output(blocks: blocks, text: text, translation: nil, error: nil))
    }
    let overlay = args.contains("--overlay")
    if text.isEmpty {
      emit(Output(text: "", translation: "", error: ErrInfo(code: "no_text", message: "未识别到文字")))
    }

    // 用 NaturalLanguage 本地检测源语言（NLLanguage.rawValue 即 BCP47 标识）
    let recognizer = NLLanguageRecognizer()
    recognizer.processString(text)
    let hypotheses = recognizer.languageHypotheses(withMaximum: 5)
    let dominant = recognizer.dominantLanguage?.rawValue
    let confidence = recognizer.dominantLanguage.flatMap { hypotheses[$0] } ?? 0

    // 置信度不足 0.5 时优先用字符集启发式（代码标识符/短文本常见）
    let heuristic = heuristicLanguage(for: text)
    guard var sourceId = (confidence >= 0.5 ? dominant : nil) ?? heuristic ?? dominant else {
      emit(Output(text: text, translation: nil, error: ErrInfo(code: "language_unknown", message: "无法确定源语言")))
    }

    // 原文已是目标语言，直接返回
    if sourceId == targetId {
      emit(Output(blocks: blocks, text: text, translation: text, error: nil))
    }

    let target = Locale.Language(identifier: targetId)
    let availability = LanguageAvailability()
    var status = await availability.status(from: Locale.Language(identifier: sourceId), to: target)

    // 检测出的语言不被支持时，再用字符集启发式兜底重试一次
    if status == .unsupported, let h = heuristic, h != sourceId {
      sourceId = h
      if sourceId == targetId {
        emit(Output(blocks: blocks, text: text, translation: text, error: nil))
      }
      status = await availability.status(from: Locale.Language(identifier: sourceId), to: target)
    }

    if status == .installed {
      do {
        let session = TranslationSession(installedSource: Locale.Language(identifier: sourceId), target: target)
        if overlay {
          // The batch API can fail for a mixed-language selection on macOS.
          // Preserve the exact OCR-to-translation mapping even for wrapped lines.
          for i in blocks.indices {
            let line = blocks[i].text
            if !line.contains(where: { $0.isLetter }) {
              blocks[i].translation = line
              continue
            }
            let translated = try await session.translate(line)
            blocks[i].translation = translated.targetText
          }
          let result = blocks.map { $0.translation ?? $0.text }.joined(separator: "\n")
          emit(Output(blocks: blocks, text: text, translation: result, error: nil))
        }
        let response = try await session.translate(text)
        emit(Output(text: text, translation: response.targetText, error: nil))
      } catch {
        emit(Output(text: text, translation: nil, error: ErrInfo(code: "translate_failed", message: "\(error)")))
      }
    } else if status == .supported {
      emit(Output(text: text, translation: nil, error: ErrInfo(code: "language_pack_missing", message: "系统翻译语言包未安装")))
    } else {
      emit(Output(text: text, translation: nil, error: ErrInfo(code: "language_pair_unsupported", message: "系统翻译不支持该语言对")))
    }
  }
}
