import Foundation
import Vision
import ImageIO
import CoreGraphics
import CryptoKit

// Reproducible local quality probe, not a production OCR provider.
// Run: swift -module-cache-path /tmp/vision-module-cache \
//   vision_probe.swift source.png output-prefix
// Both paths are required. The output-prefix directory must already exist.

struct Bounds: Codable {
    let x: Double
    let y: Double
    let width: Double
    let height: Double
    var area: Double { width * height }
}

struct OcrBlock: Codable {
    let text: String
    let status: String
    let bounds: Bounds
}

struct OcrResponse: Codable {
    let width: Int
    let height: Int
    let blocks: [OcrBlock]
}

struct Observation: Codable {
    let text: String
    let confidence: Float
    let bounds: Bounds
    let tileIndex: Int
    let observationIndex: Int
}

struct Tile: Codable {
    let index: Int
    let x: Int
    let y: Int
    let width: Int
    let height: Int
    let elapsedSeconds: Double
    let observations: Int
}

struct Deduplication: Codable {
    let retainedTile: Int
    let retainedObservation: Int
    let removedTile: Int
    let removedObservation: Int
    let text: String
    let overlapOfSmallerBox: Double
}

struct RunReport: Codable {
    let mode: String
    let elapsedSeconds: Double
    let rawObservationCount: Int
    let retainedBlockCount: Int
    let recognizedCharacters: Int
    let recognizedNonWhitespaceCharacters: Int
    let meanConfidence: Double?
    let minimumConfidence: Float?
    let confidenceBelow05: Int
    let outputBoundsClippedIndices: [Int]
    let tiles: [Tile]
    let duplicates: [Deduplication]
    let responsePath: String
    let observationPath: String
    let rawObservationPath: String
    let textPath: String
}

func clipToImage(_ bounds: Bounds, width: Int, height: Int) throws -> Bounds {
    let x = max(0, bounds.x)
    let y = max(0, bounds.y)
    let right = min(Double(width), bounds.x + bounds.width)
    let bottom = min(Double(height), bounds.y + bounds.height)
    guard right > x && bottom > y else {
        throw NSError(domain: "OCRProbe", code: 3, userInfo: [NSLocalizedDescriptionKey: "Observation lies wholly outside original image"])
    }
    return Bounds(x: x, y: y, width: right - x, height: bottom - y)
}

func writeJSON<T: Encodable>(_ value: T, _ path: String) throws {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
    try encoder.encode(value).write(to: URL(fileURLWithPath: path), options: .atomic)
}

func makeRequest() -> VNRecognizeTextRequest {
    let request = VNRecognizeTextRequest()
    request.revision = VNRecognizeTextRequest.currentRevision
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["ko-KR", "en-US"]
    request.usesLanguageCorrection = false
    request.minimumTextHeight = 0
    request.automaticallyDetectsLanguage = false
    request.customWords = []
    return request
}

func recognize(_ image: CGImage, tileIndex: Int, top: Int) throws -> [Observation] {
    let request = makeRequest()
    let handler = VNImageRequestHandler(cgImage: image, orientation: .up, options: [:])
    try handler.perform([request])
    return (request.results ?? []).enumerated().compactMap { index, observation in
        guard let candidate = observation.topCandidates(1).first else { return nil }
        let rect = observation.boundingBox
        // Vision normalized lower-left coordinates -> original image top-left pixels.
        let bounds = Bounds(
            x: Double(rect.minX) * Double(image.width),
            y: Double(top) + (1 - Double(rect.maxY)) * Double(image.height),
            width: Double(rect.width) * Double(image.width),
            height: Double(rect.height) * Double(image.height)
        )
        return Observation(text: candidate.string, confidence: candidate.confidence,
                           bounds: bounds, tileIndex: tileIndex, observationIndex: index)
    }
}

func noWhitespace(_ text: String) -> String {
    text.filter { !$0.isWhitespace }
}

func overlap(_ a: Bounds, _ b: Bounds) -> Double {
    let width = max(0, min(a.x + a.width, b.x + b.width) - max(a.x, b.x))
    let height = max(0, min(a.y + a.height, b.y + b.height) - max(a.y, b.y))
    return width * height / max(0.000001, min(a.area, b.area))
}

func deduplicate(_ observations: [Observation]) -> ([Observation], [Deduplication]) {
    var kept: [Observation] = []
    var removed: [Deduplication] = []
    for candidate in observations {
        let key = noWhitespace(candidate.text)
        guard !key.isEmpty else { continue }
        if let index = kept.firstIndex(where: {
            $0.tileIndex != candidate.tileIndex && noWhitespace($0.text) == key
                && overlap($0.bounds, candidate.bounds) >= 0.5
        }) {
            let previous = kept[index]
            let preferCandidate = candidate.confidence > previous.confidence
                || (candidate.confidence == previous.confidence && candidate.bounds.area > previous.bounds.area)
            let winner = preferCandidate ? candidate : previous
            let loser = preferCandidate ? previous : candidate
            kept[index] = winner
            removed.append(Deduplication(
                retainedTile: winner.tileIndex, retainedObservation: winner.observationIndex,
                removedTile: loser.tileIndex, removedObservation: loser.observationIndex,
                text: winner.text, overlapOfSmallerBox: overlap(previous.bounds, candidate.bounds)
            ))
        } else {
            kept.append(candidate)
        }
    }
    return (kept, removed)
}

func run(_ image: CGImage, prefix: String, tiled: Bool) throws -> RunReport {
    let started = ProcessInfo.processInfo.systemUptime
    var raw: [Observation] = []
    var tiles: [Tile] = []
    let tileHeight = 1800
    let overlapPixels = 200
    var top = 0
    repeat {
        let height = tiled ? min(tileHeight, image.height - top) : image.height
        let source: CGImage
        if tiled {
            guard let cropped = image.cropping(to: CGRect(x: 0, y: top, width: image.width, height: height)) else {
                throw NSError(domain: "OCRProbe", code: 2, userInfo: [NSLocalizedDescriptionKey: "Tile crop failed"])
            }
            source = cropped
        } else {
            source = image
        }
        let tileStarted = ProcessInfo.processInfo.systemUptime
        let recognized = try recognize(source, tileIndex: tiles.count, top: top)
        tiles.append(Tile(index: tiles.count, x: 0, y: top, width: image.width, height: height,
                          elapsedSeconds: ProcessInfo.processInfo.systemUptime - tileStarted,
                          observations: recognized.count))
        raw.append(contentsOf: recognized)
        print("\(tiled ? "tiled" : "full") tile \(tiles.count - 1): y=\(top), h=\(height), blocks=\(recognized.count)")
        fflush(stdout)
        if !tiled || top + height >= image.height { break }
        top += tileHeight - overlapPixels
    } while top < image.height

    let deduplicated = tiled ? deduplicate(raw) : (raw, [Deduplication]())
    let observations = deduplicated.0.sorted {
        $0.bounds.y == $1.bounds.y ? $0.bounds.x < $1.bounds.x : $0.bounds.y < $1.bounds.y
    }
    let clippedIndices = observations.enumerated().compactMap { index, observation in
        let b = observation.bounds
        return b.x < 0 || b.y < 0 || b.x + b.width > Double(image.width)
            || b.y + b.height > Double(image.height) ? index : nil
    }
    let response = OcrResponse(width: image.width, height: image.height,
                               blocks: try observations.map {
                                   OcrBlock(text: $0.text, status: "available",
                                            bounds: try clipToImage($0.bounds, width: image.width, height: image.height))
                               })
    let mode = tiled ? "tiled" : "full"
    let base = "\(prefix)-\(mode)"
    let text = observations.map(\.text).joined(separator: "\n")
    let report = RunReport(
        mode: mode, elapsedSeconds: ProcessInfo.processInfo.systemUptime - started,
        rawObservationCount: raw.count, retainedBlockCount: observations.count,
        recognizedCharacters: text.count,
        recognizedNonWhitespaceCharacters: noWhitespace(text).count,
        meanConfidence: observations.isEmpty ? nil : observations.map { Double($0.confidence) }.reduce(0, +) / Double(observations.count),
        minimumConfidence: observations.map(\.confidence).min(),
        confidenceBelow05: observations.filter { $0.confidence < 0.5 }.count,
        outputBoundsClippedIndices: clippedIndices,
        tiles: tiles, duplicates: deduplicated.1,
        responsePath: base + ".json", observationPath: base + "-observations.json",
        rawObservationPath: base + "-raw-observations.json", textPath: base + ".txt"
    )
    try writeJSON(response, report.responsePath)
    try writeJSON(observations, report.observationPath)
    try writeJSON(raw, report.rawObservationPath)
    try text.write(toFile: report.textPath, atomically: true, encoding: .utf8)
    return report
}

let args = CommandLine.arguments
guard args.count == 3 else {
    FileHandle.standardError.write(Data("Usage: swift vision_probe.swift <source-image> <output-prefix>\n".utf8))
    exit(64)
}
let sourcePath = args[1]
let outputPrefix = args[2]
guard let imageSource = CGImageSourceCreateWithURL(URL(fileURLWithPath: sourcePath) as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(imageSource, 0, nil) else {
    fatalError("Cannot decode source image")
}
let request = makeRequest()
let languages = try request.supportedRecognitionLanguages()
guard ["ko-KR", "en-US"].allSatisfy(languages.contains) else {
    fatalError("Requested recognition languages are not available: \(languages)")
}
print("Vision revision \(request.revision); accurate languages include ko-KR and en-US; image \(image.width)x\(image.height)")
fflush(stdout)
let full = try run(image, prefix: outputPrefix, tiled: false)
let tiled = try run(image, prefix: outputPrefix, tiled: true)
let metadata: [String: Any] = [
    "engine": "Apple Vision VNRecognizeTextRequest",
    "modelVersion": "Not exposed by this API; request revision and OS build identify the environment",
    "os": ProcessInfo.processInfo.operatingSystemVersionString,
    "requestRevision": request.revision,
    "supportedRevisions": Array(VNRecognizeTextRequest.supportedRevisions),
    "supportedRecognitionLanguages": languages,
    "sourcePath": sourcePath,
    "sourceSHA256": SHA256.hash(data: try Data(contentsOf: URL(fileURLWithPath: sourcePath))).map { String(format: "%02x", $0) }.joined(),
    "width": image.width,
    "height": image.height,
    "settings": [
        "recognitionLevel": "accurate", "recognitionLanguages": ["ko-KR", "en-US"],
        "usesLanguageCorrection": false, "automaticallyDetectsLanguage": false,
        "minimumTextHeight": 0, "customWords": [], "topCandidates": 1,
        "orientation": "up", "preprocessing": "none", "hardware": "Vision default automatic compute selection",
        "tileHeightPixels": 1800, "tileOverlapPixels": 200,
    ],
    "coordinateMapping": "Vision normalized lower-left bounds -> original top-left pixels: x=minX*tileWidth, y=tileTop+(1-maxY)*tileHeight; width/height scaled by tile dimensions. Response boxes are intersected with the original image bounds; observation files preserve unclipped coordinates.",
    "deduplication": "Across different tiles only: whitespace-insensitive exact text equality AND intersection/min(box area) >= 0.5; retain higher confidence then larger box. Output text is not normalized. Different OCR strings/segmentations are retained and may still duplicate.",
    "ordering": "Ascending original pixel top, then left; not a semantic reading-order reconstruction",
    "confidenceCaution": "Provider confidence is not a measured character accuracy; no ground-truth transcript was used",
    "timingCaution": "Full runs first, tiles second in one process; elapsed excludes compilation and file output, and is not a cold-start-normalized benchmark",
    "runs": try [full, tiled].map { try JSONSerialization.jsonObject(with: JSONEncoder().encode($0)) },
]
let reportPath = outputPrefix + "-report.json"
try JSONSerialization.data(withJSONObject: metadata, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes])
    .write(to: URL(fileURLWithPath: reportPath), options: .atomic)
print("Report: \(reportPath)")
