import Foundation
import CoreGraphics
import ImageIO

// Diagnostic visuel borné : vue Recentrer, 1280×720, Nuit, hybride, pause.
// Le seuil identifie la bande cyan de ce cas ; ce n'est pas un oracle général de réalisme.
let path = CommandLine.arguments[1]
let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil)!
let image = CGImageSourceCreateImageAtIndex(source, 0, nil)!
precondition(image.width == 1280 && image.height == 720)
var bytes = [UInt8](repeating: 0, count: 1280 * 720 * 4)
let context = CGContext(data: &bytes, width: 1280, height: 720, bitsPerComponent: 8,
                        bytesPerRow: 1280 * 4, space: CGColorSpaceCreateDeviceRGB(),
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
context.draw(image, in: CGRect(x: 0, y: 0, width: 1280, height: 720))
var bright = 0
var total = 0
for x in 600..<700 {
    let yTop = 324 + Int(Double(x - 600) * 0.19)
    for y in yTop..<(yTop + 16) {
        let i = (y * 1280 + x) * 4
        let r = Double(bytes[i]), g = Double(bytes[i+1]), b = Double(bytes[i+2])
        if g > 145 && b > 150 && b > r + 12 { bright += 1 }
        total += 1
    }
}
let ratio = Double(bright) / Double(total)
print("{\"cyanBandRatio\": \(ratio), \"maxRatio\": 0.25, \"passed\": \(ratio <= 0.25)}")
exit(ratio <= 0.25 ? 0 : 1)
