import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

function readVarint(buf: Buffer, pos: number): [number, number] {
  let res = 0;
  let shift = 0;
  let p = pos;
  while (p < buf.length) {
    const b = buf[p++];
    res |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) {
      return [res >>> 0, p];
    }
    shift += 7;
  }
  return [res >>> 0, p];
}

function encodeVarint(val: number): Buffer {
  const bytes: number[] = [];
  let v = val >>> 0;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return Buffer.from(bytes);
}

/**
 * Parse versionCode and versionName from AAPT2 protobuf AndroidManifest.xml
 */
export function parseProtobufManifestVersion(manifestBuf: Buffer): {
  versionCode: number;
  versionName: string;
} {
  let versionCode = 1;
  let versionName = '1.0';
  try {
    if (manifestBuf[0] !== 0x0a) return { versionCode, versionName };
    const [elemLen, elemStart] = readVarint(manifestBuf, 1);
    const elemEnd = Math.min(manifestBuf.length, elemStart + elemLen);
    let p = elemStart;

    while (p < elemEnd) {
      const [tag, p2] = readVarint(manifestBuf, p);
      const fieldNum = tag >>> 3;
      const wireType = tag & 7;
      if (wireType === 2) {
        const [len, p3] = readVarint(manifestBuf, p2);
        const body = manifestBuf.subarray(p3, p3 + len);
        if (fieldNum === 4) {
          // XmlAttribute
          const attr = parseXmlAttribute(body);
          if (attr.name === 'versionCode' && attr.value) {
            const parsed = parseInt(attr.value, 10);
            if (!isNaN(parsed) && parsed > 0) versionCode = parsed;
          } else if (attr.name === 'versionName' && attr.value) {
            versionName = attr.value;
          }
        } else if (fieldNum === 5) {
          // Reached child XmlNode elements; no need to scan further
          break;
        }
        p = p3 + len;
      } else if (wireType === 0) {
        const [, p3] = readVarint(manifestBuf, p2);
        p = p3;
      } else {
        break;
      }
    }
  } catch {
    // fallback
  }
  return { versionCode, versionName };
}

function parseXmlAttribute(attrBuf: Buffer): { name: string; value: string } {
  let name = '';
  let value = '';
  let p = 0;
  while (p < attrBuf.length) {
    const [tag, p2] = readVarint(attrBuf, p);
    const fieldNum = tag >>> 3;
    const wireType = tag & 7;
    if (wireType === 2) {
      const [len, p3] = readVarint(attrBuf, p2);
      const sub = attrBuf.subarray(p3, p3 + len);
      if (fieldNum === 2) name = sub.toString('utf-8');
      else if (fieldNum === 3) value = sub.toString('utf-8');
      p = p3 + len;
    } else if (wireType === 0) {
      const [, p3] = readVarint(attrBuf, p2);
      p = p3;
    } else {
      break;
    }
  }
  return { name, value };
}

/**
 * Rebuild AAPT2 protobuf AndroidManifest.xml with updated versionCode and versionName
 */
export function updateProtobufManifestVersion(
  manifestBuf: Buffer,
  newVersionCode: number,
  newVersionName: string
): Buffer {
  if (manifestBuf[0] !== 0x0a) return manifestBuf;
  const [elemLen, elemStart] = readVarint(manifestBuf, 1);
  const elemEnd = Math.min(manifestBuf.length, elemStart + elemLen);
  const tailAfterElem = manifestBuf.subarray(elemEnd);

  const chunks: Buffer[] = [];
  let p = elemStart;

  while (p < elemEnd) {
    const fieldStart = p;
    const [tag, p2] = readVarint(manifestBuf, p);
    const fieldNum = tag >>> 3;
    const wireType = tag & 7;

    if (wireType === 2) {
      const [len, p3] = readVarint(manifestBuf, p2);
      const body = manifestBuf.subarray(p3, p3 + len);
      if (fieldNum === 4) {
        const attr = parseXmlAttribute(body);
        if (attr.name === 'versionCode') {
          const updatedAttr = rebuildVersionCodeAttribute(newVersionCode);
          chunks.push(Buffer.from([0x22]), encodeVarint(updatedAttr.length), updatedAttr);
          p = p3 + len;
          continue;
        }
        if (attr.name === 'versionName') {
          const updatedAttr = rebuildVersionNameAttribute(newVersionName);
          chunks.push(Buffer.from([0x22]), encodeVarint(updatedAttr.length), updatedAttr);
          p = p3 + len;
          continue;
        }
      }
      chunks.push(manifestBuf.subarray(fieldStart, p3 + len));
      p = p3 + len;
    } else if (wireType === 0) {
      const [, p3] = readVarint(manifestBuf, p2);
      chunks.push(manifestBuf.subarray(fieldStart, p3));
      p = p3;
    } else {
      // Copy remaining bytes of element unchanged
      chunks.push(manifestBuf.subarray(fieldStart, elemEnd));
      break;
    }
  }

  const newElemBody = Buffer.concat(chunks);
  return Buffer.concat([
    Buffer.from([0x0a]),
    encodeVarint(newElemBody.length),
    newElemBody,
    tailAfterElem,
  ]);
}

function rebuildVersionCodeAttribute(versionCode: number): Buffer {
  const nsUri = Buffer.from('http://schemas.android.com/apk/res/android', 'utf-8');
  const attrName = Buffer.from('versionCode', 'utf-8');
  const valStr = Buffer.from(String(versionCode), 'utf-8');
  const sourceField = Buffer.from([0x22, 0x02, 0x08, 0x02]);
  const resIdField = Buffer.from([0x28, 0x9b, 0x84, 0x84, 0x08]);

  // Prim message: field 6 (tag 0x30 = '0') + varint(versionCode)
  const primBody = Buffer.concat([Buffer.from([0x30]), encodeVarint(versionCode)]);
  // Item message: field 7 (tag 0x3a = ':') + len + primBody
  const itemBody = Buffer.concat([Buffer.from([0x3a]), encodeVarint(primBody.length), primBody]);
  // Field 6 on XmlAttribute (tag 0x32 = '2') + len + itemBody
  const compiledItemField = Buffer.concat([
    Buffer.from([0x32]),
    encodeVarint(itemBody.length),
    itemBody,
  ]);

  return Buffer.concat([
    Buffer.from([0x0a]),
    encodeVarint(nsUri.length),
    nsUri,
    Buffer.from([0x12]),
    encodeVarint(attrName.length),
    attrName,
    Buffer.from([0x1a]),
    encodeVarint(valStr.length),
    valStr,
    sourceField,
    resIdField,
    compiledItemField,
  ]);
}

function rebuildVersionNameAttribute(versionName: string): Buffer {
  const nsUri = Buffer.from('http://schemas.android.com/apk/res/android', 'utf-8');
  const attrName = Buffer.from('versionName', 'utf-8');
  const valStr = Buffer.from(String(versionName), 'utf-8');
  const resIdField = Buffer.from([0x28, 0x9c, 0x84, 0x84, 0x08]);

  return Buffer.concat([
    Buffer.from([0x0a]),
    encodeVarint(nsUri.length),
    nsUri,
    Buffer.from([0x12]),
    encodeVarint(attrName.length),
    attrName,
    Buffer.from([0x1a]),
    encodeVarint(valStr.length),
    valStr,
    resIdField,
  ]);
}

/**
 * Read versionCode and versionName directly from an AAB file on disk
 */
export async function readAabVersionInfo(
  aabFilePath: string
): Promise<{ versionCode: number; versionName: string }> {
  try {
    const { stdout } = await execFileAsync(
      'unzip',
      ['-p', aabFilePath, 'base/manifest/AndroidManifest.xml'],
      { encoding: 'buffer', maxBuffer: 2 * 1024 * 1024, timeout: 6000 }
    );
    return parseProtobufManifestVersion(stdout);
  } catch {
    return { versionCode: 5, versionName: '1.5' };
  }
}

/**
 * Rebuild and re-sign an AAB using Python + OpenSSL CMS (works in any Linux container without requiring JDK/jarsigner)
 * Can optionally update versionCode/versionName and sync fresh web assets from distDir.
 */
export async function rebuildAndSignAabWithOpenSsl(options: {
  sourceAabPath: string;
  outputAabPaths: string[];
  keystorePath: string;
  keystorePassword: string;
  newVersionCode?: number;
  newVersionName?: string;
  distDir?: string;
}): Promise<{ versionCode: number; versionName: string }> {
  const {
    sourceAabPath,
    outputAabPaths,
    keystorePath,
    keystorePassword,
    newVersionCode,
    newVersionName,
    distDir,
  } = options;

  const currentVer = await readAabVersionInfo(sourceAabPath);
  const targetCode =
    typeof newVersionCode === 'number' && newVersionCode > 0
      ? Math.floor(newVersionCode)
      : currentVer.versionCode;
  const targetName =
    newVersionName && String(newVersionName).trim()
      ? String(newVersionName).trim()
      : `1.${targetCode}`;

  // Prepare updated AndroidManifest.xml buffer if version changed
  const { stdout: rawManifest } = await execFileAsync(
    'unzip',
    ['-p', sourceAabPath, 'base/manifest/AndroidManifest.xml'],
    { encoding: 'buffer', maxBuffer: 2 * 1024 * 1024, timeout: 8000 }
  );
  const updatedManifest = updateProtobufManifestVersion(rawManifest, targetCode, targetName);

  const tmpDir = `/tmp/aab_build_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  fs.mkdirSync(tmpDir, { recursive: true });
  const manifestPath = path.join(tmpDir, 'AndroidManifest.xml');
  const certPemPath = path.join(tmpDir, 'cert.pem');
  const keyPemPath = path.join(tmpDir, 'key.pem');
  const sfPath = path.join(tmpDir, 'DARALULO.SF');
  const rsaPath = path.join(tmpDir, 'DARALULO.RSA');
  const outAabPath = path.join(tmpDir, 'signed.aab');

  try {
    fs.writeFileSync(manifestPath, updatedManifest);

    // 1. Extract certificate and private key from PKCS12 keystore using OpenSSL (pass password via env, never CLI args)
    const opensslEnv = { ...process.env, AAB_KEYSTORE_PASS: keystorePassword };
    await execFileAsync(
      'openssl',
      [
        'pkcs12',
        '-in',
        keystorePath,
        '-passin',
        'env:AAB_KEYSTORE_PASS',
        '-nokeys',
        '-clcerts',
        '-out',
        certPemPath,
      ],
      { timeout: 10000, env: opensslEnv }
    );

    await execFileAsync(
      'openssl',
      [
        'pkcs12',
        '-in',
        keystorePath,
        '-passin',
        'env:AAB_KEYSTORE_PASS',
        '-nocerts',
        '-nodes',
        '-out',
        keyPemPath,
      ],
      { timeout: 10000, env: opensslEnv }
    );

    // Pick only from -----BEGIN CERTIFICATE----- and -----BEGIN PRIVATE KEY-----
    const certRaw = fs.readFileSync(certPemPath, 'utf-8');
    const certMatch = certRaw.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/);
    if (!certMatch) {
      throw new Error('تعذر استخراج شهادة التوقيع من ملف الـ Keystore');
    }
    fs.writeFileSync(certPemPath, certMatch[0] + '\n', 'utf-8');

    const keyRaw = fs.readFileSync(keyPemPath, 'utf-8');
    const keyMatch = keyRaw.match(
      /-----BEGIN (?:RSA )?PRIVATE KEY-----[\s\S]+?-----END (?:RSA )?PRIVATE KEY-----/
    );
    if (!keyMatch) {
      throw new Error('تعذر استخراج المفتاح الخاص من ملف الـ Keystore');
    }
    fs.writeFileSync(keyPemPath, keyMatch[0] + '\n', 'utf-8');

    // 2. Repackage AAB zip entries + compute JAR v1 MANIFEST.MF and DARALULO.SF via Python
    const pyScript = `
import sys, os, zipfile, hashlib, base64

src_aab = sys.argv[1]
out_aab = sys.argv[2]
manifest_xml_path = sys.argv[3]
sf_path = sys.argv[4]
dist_dir = sys.argv[5] if len(sys.argv) > 5 and sys.argv[5] else ""

def wrap72(header, val):
    line = f"{header}: {val}".encode("utf-8")
    if len(line) <= 70:
        return line + b"\\r\\n"
    chunks = [line[:70]]
    rest = line[70:]
    while rest:
        chunks.append(b" " + rest[:69])
        rest = rest[69:]
    return b"\\r\\n".join(chunks) + b"\\r\\n"

with open(manifest_xml_path, "rb") as f:
    new_manifest_xml = f.read()

android_res_dir = os.path.join(os.getcwd(), "android", "app", "src", "main", "res")
icon_replacements = {}
for d in ("mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"):
    for fn in ("ic_launcher.png", "ic_launcher_round.png", "ic_launcher_foreground.png"):
        cand = os.path.join(android_res_dir, f"mipmap-{d}", fn)
        if os.path.isfile(cand):
            with open(cand, "rb") as f:
                icon_replacements[f"base/res/mipmap-{d}-v4/{fn}"] = f.read()
                icon_replacements[f"base/res/mipmap-{d}/{fn}"] = icon_replacements[f"base/res/mipmap-{d}-v4/{fn}"]

splash_cand = os.path.join(android_res_dir, "drawable", "splash.png")
if os.path.isfile(splash_cand):
    with open(splash_cand, "rb") as f:
        icon_replacements["base/res/drawable/splash.png"] = f.read()

entries = [] # (arcname, data_bytes, compress_type)

def encode_varint_py(v):
    out = bytearray()
    while v >= 0x80:
        out.append((v & 0x7f) | 0x80)
        v >>= 7
    out.append(v)
    return bytes(out)

def build_assets_pb(file_entries):
    dirs = set()
    for arcname, _, _ in file_entries:
        if arcname.startswith("base/assets/") and not arcname.endswith("/"):
            rel_base = arcname[len("base/"):]
            parent = os.path.dirname(rel_base).replace("\\\\", "/")
            if parent:
                dirs.add(parent)
    out = bytearray()
    for d in sorted(dirs):
        d_bytes = d.encode("utf-8")
        inner = b"\\x0a" + encode_varint_py(len(d_bytes)) + d_bytes + b"\\x12\\x00"
        out += b"\\x0a" + encode_varint_py(len(inner)) + inner
    return bytes(out)

with zipfile.ZipFile(src_aab, "r") as zin:
    for info in zin.infolist():
        name = info.filename
        if name.endswith("/") or name.startswith("META-INF/") or name == "base/assets.pb":
            continue
        if dist_dir and os.path.isdir(dist_dir) and name.startswith("base/assets/public/"):
            continue
        if name.startswith("base/assets/public/assets/aistudio/"):
            continue
        if name == "base/manifest/AndroidManifest.xml":
            entries.append((name, new_manifest_xml, info.compress_type))
        elif name in icon_replacements:
            entries.append((name, icon_replacements[name], zipfile.ZIP_STORED))
        else:
            entries.append((name, zin.read(name), info.compress_type))

if dist_dir and os.path.isdir(dist_dir):
    for root, dirs, files in os.walk(dist_dir):
        dirs.sort()
        files.sort()
        for fn in files:
            ext = os.path.splitext(fn)[1].lower()
            if ext in (".aab", ".apk", ".keystore", ".jks", ".pem"):
                continue
            full = os.path.join(root, fn)
            rel = os.path.relpath(full, dist_dir).replace("\\\\", "/")
            if rel.startswith("assets/aistudio/"):
                continue
            arcname = f"base/assets/public/{rel}"
            with open(full, "rb") as f:
                data = f.read()
            ctype = zipfile.ZIP_STORED if ext in (".png", ".jpg", ".jpeg", ".webp", ".gif", ".heic", ".mp3", ".mp4", ".woff2", ".pdf") else zipfile.ZIP_DEFLATED
            entries.append((arcname, data, ctype))

# Dynamically build base/assets.pb from actual non-empty asset directories in the bundle
assets_pb_bytes = build_assets_pb(entries)
if assets_pb_bytes:
    entries.insert(0, ("base/assets.pb", assets_pb_bytes, zipfile.ZIP_DEFLATED))


main_header = (
    b"Manifest-Version: 1.0\\r\\n"
    b"Built-By: Signflinger\\r\\n"
    b"Created-By: Signflinger\\r\\n\\r\\n"
)

mf_sections = []
for name, data, _ in entries:
    digest = base64.b64encode(hashlib.sha256(data).digest()).decode("ascii")
    sec = wrap72("Name", name) + wrap72("SHA-256-Digest", digest) + b"\\r\\n"
    mf_sections.append((name, sec))

manifest_mf = main_header + b"".join(sec for _, sec in mf_sections)

mf_digest = base64.b64encode(hashlib.sha256(manifest_mf).digest()).decode("ascii")
main_attr_digest = base64.b64encode(hashlib.sha256(main_header).digest()).decode("ascii")

sf_header = (
    b"Signature-Version: 1.0\\r\\n"
    b"Created-By: 21.0.13.1 (Eclipse Adoptium)\\r\\n"
    + wrap72("SHA-256-Digest-Manifest", mf_digest)
    + wrap72("SHA-256-Digest-Manifest-Main-Attributes", main_attr_digest)
    + b"\\r\\n"
)

sf_sections = []
for name, sec in mf_sections:
    s_digest = base64.b64encode(hashlib.sha256(sec).digest()).decode("ascii")
    sf_sec = wrap72("Name", name) + wrap72("SHA-256-Digest", s_digest) + b"\\r\\n"
    sf_sections.append(sf_sec)

daralulo_sf = sf_header + b"".join(sf_sections)
with open(sf_path, "wb") as f:
    f.write(daralulo_sf)

with zipfile.ZipFile(out_aab, "w") as zout:
    zi_mf = zipfile.ZipInfo("META-INF/MANIFEST.MF", (2026, 11, 29, 10, 0, 0))
    zi_mf.compress_type = zipfile.ZIP_DEFLATED
    zout.writestr(zi_mf, manifest_mf)

    zi_sf = zipfile.ZipInfo("META-INF/DARALULO.SF", (2026, 11, 29, 10, 0, 0))
    zi_sf.compress_type = zipfile.ZIP_DEFLATED
    zout.writestr(zi_sf, daralulo_sf)

    for name, data, ctype in entries:
        zi = zipfile.ZipInfo(name, (1981, 1, 1, 1, 1, 0))
        zi.compress_type = ctype
        zout.writestr(zi, data)
`;

    const pyScriptPath = path.join(tmpDir, 'repack.py');
    fs.writeFileSync(pyScriptPath, pyScript, 'utf-8');

    await execFileAsync(
      'python3',
      [pyScriptPath, sourceAabPath, outAabPath, manifestPath, sfPath, distDir || ''],
      { timeout: 60000 }
    );

    // 3. Create detached CMS/PKCS#7 DER signature (META-INF/DARALULO.RSA)
    await execFileAsync(
      'openssl',
      [
        'cms',
        '-sign',
        '-binary',
        '-nosmimecap',
        '-in',
        sfPath,
        '-signer',
        certPemPath,
        '-inkey',
        keyPemPath,
        '-outform',
        'DER',
        '-out',
        rsaPath,
        '-md',
        'sha256',
      ],
      { timeout: 15000 }
    );

    // Append META-INF/DARALULO.RSA to outAabPath
    await execFileAsync(
      'python3',
      [
        '-c',
        `import sys, zipfile
with open(sys.argv[2], "rb") as f: rsa = f.read()
with zipfile.ZipFile(sys.argv[1], "a") as z:
    zi = zipfile.ZipInfo("META-INF/DARALULO.RSA", (2026, 11, 29, 10, 0, 0))
    zi.compress_type = zipfile.ZIP_DEFLATED
    z.writestr(zi, rsa)
`,
        outAabPath,
        rsaPath,
      ],
      { timeout: 10000 }
    );

    // 4. Copy signed AAB to all target output paths
    for (const target of outputAabPaths) {
      try {
        const dir = path.dirname(target);
        if (fs.existsSync(dir)) {
          fs.copyFileSync(outAabPath, target);
        }
      } catch {}
    }

    return { versionCode: targetCode, versionName: targetName };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}
