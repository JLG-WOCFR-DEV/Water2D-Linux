"""Generate the original Water2D beach ball and board GLBs with embedded RGB maps."""
import hashlib
import json
import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SIZE = 256


def png_chunk(kind, payload):
    return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload))


def albedo(kind):
    panels = [(242, 76, 59), (251, 204, 68), (25, 166, 176), (246, 243, 217),
              (46, 105, 173), (250, 147, 51)]
    rows = bytearray()
    for y in range(SIZE):
        rows.append(0)
        v = (y + 0.5) / SIZE
        for x in range(SIZE):
            u = (x + 0.5) / SIZE
            if kind == "beach-ball":
                stripe = u * len(panels)
                color = panels[int(stripe)]
                if min(stripe % 1, 1 - stripe % 1) < 0.022:
                    color = tuple(int(c * 0.82) for c in color)
                if min(v, 1 - v) < 0.085:
                    color = (250, 239, 209)
                if (v - 0.065) ** 2 + (u - 0.5) ** 2 < 0.00025:
                    color = (210, 194, 166)
            else:
                # UVs go around the cross-section. Graphics repeat on the bottom.
                across = math.cos(2 * math.pi * u)
                if abs(across) > 0.92:
                    color = (18, 83, 94)
                elif abs(across) > 0.86:
                    color = (237, 244, 227)
                else:
                    line = v + 0.17 * across
                    if line < 0.29 or line > 0.82:
                        color = (22, 146, 157)
                    elif line < 0.34 or line > 0.77:
                        color = (239, 167, 61)
                    elif abs(across) < 0.018:
                        color = (197, 156, 100)
                    else:
                        grain = round(3 * math.sin(84 * across + 2 * math.sin(v * 9)))
                        color = (244 + grain, 236 + grain, 212 + grain)
            rows.extend(color)
    return (b"\x89PNG\r\n\x1a\n"
            + png_chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 2, 0, 0, 0))
            + png_chunk(b"IDAT", zlib.compress(rows, 9))
            + png_chunk(b"IEND", b""))


def generate(kind, axes, polar_axis, longitude, latitude, roughness):
    data = bytearray()
    views = []
    accessors = []

    def append(payload):
        data.extend(b"\0" * (-len(data) % 4))
        views.append({"buffer": 0, "byteOffset": len(data), "byteLength": len(payload)})
        data.extend(payload)
        return len(views) - 1

    def accessor(values, pattern, width, gl_type, component_type):
        packed = struct.pack(f"<{len(values)}{pattern}", *values)
        spec = {"bufferView": append(packed), "componentType": component_type,
                "count": len(values) // width, "type": gl_type}
        if not accessors:
            spec.update(min=[min(values[k::width]) for k in range(width)],
                        max=[max(values[k::width]) for k in range(width)])
        accessors.append(spec)

    positions, normals, uvs, indices = [], [], [], []
    for j in range(latitude + 1):
        v = j / latitude
        sin_p = math.sin(math.pi * v)
        cos_p = math.cos(math.pi * v)
        for i in range(longitude + 1):
            u = i / longitude
            a = 2 * math.pi * u
            unit = (math.cos(a) * sin_p, cos_p, -math.sin(a) * sin_p)
            if polar_axis == "z":
                unit = (unit[0], -unit[2], unit[1])
            positions.extend(q * r for q, r in zip(unit, axes))
            normal = [q / r for q, r in zip(unit, axes)]
            length = math.hypot(*normal)
            normals.extend(q / length for q in normal)
            uvs.extend((u, v))
            if i < longitude and j < latitude:
                top = j * (longitude + 1) + i
                bottom = top + longitude + 1
                if j > 0:
                    indices.extend((top, bottom, top + 1))
                if j < latitude - 1:
                    indices.extend((top + 1, bottom, bottom + 1))

    accessor(positions, "f", 3, "VEC3", 5126)
    accessor(normals, "f", 3, "VEC3", 5126)
    accessor(uvs, "f", 2, "VEC2", 5126)
    accessor(indices, "H", 1, "SCALAR", 5123)
    image_view = append(albedo(kind))
    data.extend(b"\0" * (-len(data) % 4))
    scene = {
        "asset": {"version": "2.0", "generator": "Water2D"},
        "scenes": [{"nodes": [0]}], "scene": 0,
        "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2},
                                    "indices": 3, "material": 0}]}],
        "materials": [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0},
                                                "roughnessFactor": roughness, "metallicFactor": 0}}],
        "textures": [{"source": 0}],
        "images": [{"bufferView": image_view, "mimeType": "image/png"}],
        "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(data)}],
    }
    header = json.dumps(scene, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    glb = (struct.pack("<4sII", b"glTF", 2, 28 + len(header) + len(data))
           + struct.pack("<I4s", len(header), b"JSON") + header
           + struct.pack("<I4s", len(data), b"BIN\0") + data)
    path = ROOT / "public/assets/floating-bodies" / f"{kind}.glb"
    path.write_bytes(glb)
    return len(glb), hashlib.sha256(glb).hexdigest()


if __name__ == "__main__":
    print("beach-ball", *generate("beach-ball", (1, 1, 1), "y", 36, 16, 0.29))
    print("surfboard", *generate("surfboard", (0.55, 0.12, 1.6), "z", 20, 28, 0.36))
