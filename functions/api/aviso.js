// Envía notificaciones push (Web Push, RFC 8291 + VAPID) al celular del barbero.
// La llama la base de datos (Supabase, pg_net) cuando entra una reserva desde la página.
// No guarda nada ni tiene secretos: la llave privada VAPID viaja desde el Vault de Supabase
// y solo sirve si corresponde a esta llave pública.
const PUB = "BIxy9sv-OLBoNCGig7VxnSgqBw9T4g-jRt8lPO1a_og1qNNyOB7MdnTKNApOD8q3suCiqti_gqIiuaOidfLVULY";
const SUJETO = "https://mrbraids.pages.dev";
const SERVICIOS_PUSH = /^https:\/\/([a-z0-9-]+\.)*(googleapis\.com|mozilla\.com|mozaws\.net|push\.apple\.com|notify\.windows\.com)\//;

const te = new TextEncoder();
const b64u = {
  dec(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); const b = atob(s + "===".slice((s.length + 3) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); },
  enc(a) { let s = ""; new Uint8Array(a).forEach(c => s += String.fromCharCode(c)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
};
function junta(...partes) { const n = partes.reduce((a, p) => a + p.length, 0); const o = new Uint8Array(n); let i = 0; for (const p of partes) { o.set(p, i); i += p.length; } return o; }
async function hkdf(sal, ikm, info, largo) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: sal, info }, k, largo * 8));
}

async function cifrar(texto, p256dh, auth) {
  const uaPub = b64u.dec(p256dh), secreto = b64u.dec(auth);
  const par = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, par.privateKey, 256));
  const ikm = await hkdf(secreto, ecdh, junta(te.encode("WebPush: info\0"), uaPub, asPub), 32);
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(sal, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(sal, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, k, junta(te.encode(texto), new Uint8Array([2]))));
  const cab = new Uint8Array(21); cab.set(sal, 0); new DataView(cab.buffer).setUint32(16, 4096); cab[20] = 65;
  return junta(cab, asPub, cifrado);
}

async function firma(d, aud) {
  const pub = b64u.dec(PUB);
  const k = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d, x: b64u.enc(pub.slice(1, 33)), y: b64u.enc(pub.slice(33)), ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const cuerpo = b64u.enc(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))) + "." + b64u.enc(te.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUJETO })));
  const f = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k, te.encode(cuerpo));
  return cuerpo + "." + b64u.enc(f);
}

export async function onRequestPost({ request }) {
  let b;
  try { b = await request.json(); } catch { return new Response("json malo", { status: 400 }); }
  if (!b || typeof b.vapid_d !== "string" || !Array.isArray(b.subs) || b.subs.length > 20) return new Response("faltan datos", { status: 400 });
  const datos = JSON.stringify({ titulo: String(b.titulo || "Mr. Braids").slice(0, 80), cuerpo: String(b.cuerpo || "").slice(0, 300), url: "/panel/#agenda", fecha: String(b.fecha || "").slice(0, 10) });
  const res = [];
  for (const s of b.subs) {
    if (!s || !SERVICIOS_PUSH.test(s.endpoint || "")) { res.push({ endpoint: s && s.endpoint, status: 0 }); continue; }
    try {
      const jwt = await firma(b.vapid_d, new URL(s.endpoint).origin);
      const r = await fetch(s.endpoint, {
        method: "POST",
        headers: { Authorization: "vapid t=" + jwt + ", k=" + PUB, "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "high" },
        body: await cifrar(datos, s.p256dh, s.auth)
      });
      res.push({ endpoint: s.endpoint, status: r.status });
    } catch (e) { res.push({ endpoint: s.endpoint, status: -1, error: String(e).slice(0, 120) }); }
  }
  return Response.json({ res });
}
