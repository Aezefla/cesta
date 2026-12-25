import UIKit
import Vision

/// Guarda los datos en un archivo y las fotos de los tickets en una carpeta, todo dentro del iPhone.
final class Store {
    private let files = FileManager.default
    private let main: URL, backup: URL, photos: URL

    init() {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        main = docs.appendingPathComponent("cesta.json")
        backup = docs.appendingPathComponent("cesta-anterior.json")
        photos = docs.appendingPathComponent("tickets", isDirectory: true)
        try? files.createDirectory(at: photos, withIntermediateDirectories: true)
    }

    private func valid(_ url: URL) -> String? {
        guard let data = try? Data(contentsOf: url), (try? JSONSerialization.jsonObject(with: data)) != nil else { return nil }
        return String(data: data, encoding: .utf8)
    }

    /// `nil` si es la primera vez. Si el archivo está dañado, usa la versión anterior.
    func load() throws -> String? {
        guard files.fileExists(atPath: main.path) || files.fileExists(atPath: backup.path) else { return nil }
        if let text = valid(main) ?? valid(backup) { return text }
        throw NSError(domain: "Cesta", code: 1, userInfo: [NSLocalizedDescriptionKey: "el archivo de datos está dañado"])
    }

    func save(_ text: String) throws {
        let data = Data(text.utf8)
        _ = try JSONSerialization.jsonObject(with: data)
        if let old = valid(main) { try? Data(old.utf8).write(to: backup, options: .atomic) }
        try data.write(to: main, options: .atomic)
    }

    func photoURL(_ id: String) -> URL { photos.appendingPathComponent((id as NSString).lastPathComponent + ".jpg") }

    func savePhoto(_ image: UIImage) throws -> String {
        let id = UUID().uuidString
        guard let data = image.jpegData(compressionQuality: 0.55) else {
            throw NSError(domain: "Cesta", code: 2, userInfo: [NSLocalizedDescriptionKey: "no se ha podido guardar la foto"])
        }
        try data.write(to: photoURL(id), options: .atomic)
        return id
    }

    func deletePhotos(_ ids: [String]) { for id in ids where !id.isEmpty { try? files.removeItem(at: photoURL(id)) } }
}

/// Reconoce el texto con Vision, sin conexión. Un ticket largo se lee por tramos para no perder la letra pequeña.
enum TextReader {
    static func read(_ image: UIImage) throws -> [[String: Any]] {
        guard let cg = image.cgImage else { return [] }
        let w = CGFloat(cg.width), h = CGFloat(cg.height)
        let tile = min(h, w * 1.6), overlap = tile * 0.15
        var out: [[String: Any]] = []
        var top: CGFloat = 0, limit: CGFloat = 0
        while true {
            let last = top + tile >= h - 1
            if last { top = max(0, h - tile) }
            guard let part = cg.cropping(to: CGRect(x: 0, y: top, width: w, height: tile).integral) else { break }
            // En la zona que comparten dos tramos, cada línea se queda solo en uno de ellos.
            let to = last ? h : top + tile - overlap / 2
            out += try lines(in: part, top: top, width: w, height: tile, from: limit, to: to)
            limit = to
            if last { break }
            top += tile - overlap
        }
        return out
    }

    private static func lines(in part: CGImage, top: CGFloat, width w: CGFloat, height h: CGFloat,
                              from: CGFloat, to: CGFloat) throws -> [[String: Any]] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = ["es-ES", "en-US"]
        request.usesLanguageCorrection = false      // los tickets van llenos de abreviaturas
        try VNImageRequestHandler(cgImage: part, options: [:]).perform([request])
        return (request.results ?? []).compactMap { line in
            guard let text = line.topCandidates(1).first?.string else { return nil }
            let box = line.boundingBox
            let center = top + (1 - box.midY) * h
            guard center >= from, center < to else { return nil }
            let dx = (line.topRight.x - line.topLeft.x) * w, dy = (line.topLeft.y - line.topRight.y) * h
            let tall = hypot((line.topLeft.x - line.bottomLeft.x) * w, (line.topLeft.y - line.bottomLeft.y) * h)
            return ["t": text, "x": Double(box.minX), "w": Double(box.width),
                    "y": Double((center - tall / 2) / w), "h": Double(tall / w), "s": Double(dx == 0 ? 0 : dy / dx)]
        }
    }
}

extension UIImage {
    /// Endereza la foto según su orientación y limita su tamaño.
    func flattened(maxWidth: CGFloat) -> UIImage {
        let px = CGSize(width: size.width * scale, height: size.height * scale)
        let k = min(1, maxWidth / min(px.width, px.height))
        let target = CGSize(width: (px.width * k).rounded(), height: (px.height * k).rounded())
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: target, format: format).image { _ in draw(in: CGRect(origin: .zero, size: target)) }
    }
}
