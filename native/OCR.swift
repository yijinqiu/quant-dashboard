import Foundation
import Vision
import AppKit

struct TextLine: Codable {
    let text: String
    let confidence: Float
    let x: Double
    let y: Double
    let width: Double
    let height: Double
}

struct Recognition: Codable {
    let text: String
    let lines: [TextLine]
    let engine: String
}

do {
    let data = FileHandle.standardInput.readDataToEndOfFile()
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["zh-Hans", "en-US"]
    request.usesLanguageCorrection = true
    let handler = VNImageRequestHandler(data: data, options: [:])
    try handler.perform([request])
    let lines: [TextLine] = (request.results ?? []).compactMap { observation in
        guard let candidate = observation.topCandidates(1).first else { return nil }
        let b = observation.boundingBox
        return TextLine(text: candidate.string, confidence: candidate.confidence,
                        x: Double(b.origin.x), y: Double(1 - b.origin.y - b.height),
                        width: Double(b.width), height: Double(b.height))
    }.sorted { a, b in
        return abs(a.y - b.y) < 0.012 ? a.x < b.x : a.y < b.y
    }
    let output = Recognition(text: lines.map { $0.text }.joined(separator: "\n"), lines: lines, engine: "Apple Vision (local)")
    FileHandle.standardOutput.write(try JSONEncoder().encode(output))
} catch {
    FileHandle.standardError.write(Data("OCR failed: \(error.localizedDescription)".utf8))
    exit(1)
}
