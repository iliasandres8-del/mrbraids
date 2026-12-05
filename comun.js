// Utilidades compartidas por la página de clientes y el panel del barbero.
(function () {
  var DN = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
  var DL = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  var MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  var MESL = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function plata(v) { return "$" + Number(v || 0).toLocaleString("es-CO"); }
  // "08:30:00" -> 510
  function aMin(t) { if (!t) return null; var p = String(t).split(":"); return +p[0] * 60 + +p[1]; }
  // 510 -> "08:30"
  function aHora(m) { var h = Math.floor(m / 60), mi = m % 60; return (h < 10 ? "0" : "") + h + ":" + (mi < 10 ? "0" : "") + mi; }
  function hhmm(m) { var h = Math.floor(m / 60), mi = m % 60, ap = h >= 12 ? "p. m." : "a. m."; return (h % 12 || 12) + ":" + (mi < 10 ? "0" : "") + mi + " " + ap; }
  function corta(m) { var h = Math.floor(m / 60) % 12 || 12, mi = m % 60; return h + ":" + (mi < 10 ? "0" : "") + mi; }
  function iso(f) { return f.getFullYear() + "-" + String(f.getMonth() + 1).padStart(2, "0") + "-" + String(f.getDate()).padStart(2, "0"); }
  function deIso(s) { var p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function hoy() { var f = new Date(); f.setHours(0, 0, 0, 0); return f; }
  function sumaDias(f, n) { var g = new Date(f); g.setDate(g.getDate() + n); return g; }
  function ahoraMin() { var n = new Date(); return n.getHours() * 60 + n.getMinutes(); }
  function cruza(a1, a2, b1, b2) { return a1 < b2 && a2 > b1; }

  // horario de la base -> { dia: {abre, cierra, descansos:[[ini,fin]]} | null }
  function armarHorario(filas, descansos) {
    var H = {};
    for (var d = 0; d < 7; d++) H[d] = null;
    (filas || []).forEach(function (r) {
      if (r.activo && r.abre && r.cierra) H[r.dia] = { abre: aMin(r.abre), cierra: aMin(r.cierra), descansos: [] };
    });
    (descansos || []).forEach(function (r) { if (H[r.dia]) H[r.dia].descansos.push([aMin(r.inicio), aMin(r.fin)]); });
    return H;
  }

  // horas para empezar un servicio de "dur" minutos ese día: [{m, libre}]
  function horasDelDia(H, fecha, dur, ocupado) {
    var h = H[fecha.getDay()];
    if (!h) return [];
    var paso = dur >= 30 ? 40 : 20;
    var esHoy = iso(fecha) === iso(hoy());
    var limite = esHoy ? ahoraMin() + 15 : -1;
    var oc = (ocupado || []).filter(function (o) { return o.fecha === iso(fecha); });
    var out = [];
    for (var m = h.abre; m + dur <= h.cierra; m += paso) {
      var desc = h.descansos.filter(function (d) { return cruza(m, m + dur, d[0], d[1]); })[0];
      if (desc) { m = desc[1] - paso; continue; }
      if (m < limite) continue;
      var choca = oc.some(function (o) { return cruza(m, m + dur, aMin(o.inicio), aMin(o.fin)); });
      out.push({ m: m, libre: !choca });
    }
    return out;
  }

  function waLink(cel, texto) {
    var n = String(cel || "").replace(/\D/g, "");
    if (n.length === 10) n = "57" + n;
    return "https://wa.me/" + n + (texto ? "?text=" + encodeURIComponent(texto) : "");
  }

  window.U = { DN: DN, DL: DL, MES: MES, MESL: MESL, el: el, esc: esc, plata: plata, aMin: aMin, aHora: aHora, hhmm: hhmm, corta: corta, iso: iso, deIso: deIso, hoy: hoy, sumaDias: sumaDias, ahoraMin: ahoraMin, cruza: cruza, armarHorario: armarHorario, horasDelDia: horasDelDia, waLink: waLink };
})();
