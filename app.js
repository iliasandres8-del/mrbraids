// Página de clientes de Mr. Braids: servicios, reservas reales y cómo llegar.
(function () {
  var sb = supabase.createClient(MB.url, MB.llave);
  var el = U.el, esc = U.esc, plata = U.plata;
  var st = { serv: [], H: {}, ocupado: [], abiertas: true, s: 0, dia: null, hora: null, dias: [], mover: null, cancelarMin: 15 };
  var HOY = U.hoy();
  for (var i = 0; i < 14; i++) st.dias.push(U.sumaDias(HOY, i));

  // ---------- datos ----------
  async function cargar() {
    var r = await Promise.all([
      sb.from("mb_servicios").select("id,nombre,duracion_min,precio").eq("activo", true).order("orden"),
      sb.from("mb_horario").select("*"),
      sb.from("mb_descansos").select("*"),
      sb.from("mb_config").select("clave,valor")
    ]);
    if (r[0].error) throw r[0].error;
    st.serv = r[0].data || [];
    st.H = U.armarHorario(r[1].data, r[2].data);
    (r[3].data || []).forEach(function (c) { if (c.clave === "reservas") { st.abiertas = c.valor.activas !== false; st.cancelarMin = c.valor.cancelar_min || 15; } });
    await cargarOcupado();
  }
  async function cargarOcupado() {
    var r = await sb.rpc("mb_ocupado", { p_desde: U.iso(HOY), p_dias: 14 });
    st.ocupado = r.data || [];
  }
  function servSel() { return st.serv[st.s]; }

  // ---------- inicio ----------
  function pintarInicio() {
    var pista = document.getElementById("pista");
    pista.innerHTML = "";
    var tijera = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.1 8.1L20 20M8.1 15.9L20 4"/></svg>';
    for (var k = 0; k < 2; k++) {
      var g = el("div", "grupo");
      st.serv.forEach(function (s) { g.innerHTML += "<span>" + esc(s.nombre.toUpperCase()) + "</span>" + tijera; });
      pista.appendChild(g);
    }
    var lista = document.getElementById("lista-serv");
    lista.innerHTML = "";
    st.serv.forEach(function (s, i) {
      var a = el("a", "serv", '<span class="nom">' + esc(s.nombre) + '</span><span class="dur">' + s.duracion_min + ' min</span><span class="pre">' + plata(s.precio) + "</span>");
      a.href = "#reservar";
      a.addEventListener("click", function () { elegirServ(i); });
      lista.appendChild(a);
    });
    var cortes = st.serv.filter(function (s) { return /corte/i.test(s.nombre); }).map(function (s) { return s.precio; });
    if (cortes.length) document.getElementById("desde").textContent = plata(Math.min.apply(null, cortes));
  }

  // ---------- reservar ----------
  var btnChips = [], btnDias = [];
  function pintarChips() {
    var chips = document.getElementById("chips");
    chips.innerHTML = "";
    btnChips = st.serv.map(function (s, i) {
      var b = el("button", "chip", "<b>" + esc(s.nombre) + "</b><small>" + s.duracion_min + " min · " + plata(s.precio) + "</small>");
      b.type = "button";
      b.addEventListener("click", function () { elegirServ(i); });
      chips.appendChild(b);
      return b;
    });
    marcarChips();
  }
  function marcarChips() {
    btnChips.forEach(function (b, i) { b.setAttribute("aria-pressed", i === st.s ? "true" : "false"); });
    var sel = btnChips[st.s];
    if (sel && !document.getElementById("v-reservar").hidden) sel.scrollIntoView({ block: "nearest", inline: "center" });
  }
  function elegirServ(i) { st.s = i; st.hora = null; marcarChips(); pintarHoras(); resumen(); }

  function pintarDias() {
    var caja = document.getElementById("dias");
    caja.innerHTML = "";
    btnDias = st.dias.map(function (f, i) {
      var b = el("button", "dia", '<span class="dn">' + (i === 0 ? "Hoy" : U.DN[f.getDay()]) + '</span><span class="dd">' + f.getDate() + "</span>");
      b.type = "button";
      b.disabled = !st.H[f.getDay()];
      b.setAttribute("aria-label", U.DL[f.getDay()] + " " + f.getDate() + " de " + U.MES[f.getMonth()] + (b.disabled ? ", cerrado" : ""));
      b.addEventListener("click", function () { elegirDia(i); });
      caja.appendChild(b);
      return b;
    });
    if (st.dia == null) {
      // primer día con alguna hora libre
      st.dia = st.dias.findIndex(function (f) { return servSel() && U.horasDelDia(st.H, f, servSel().duracion_min, st.ocupado).some(function (h) { return h.libre; }); });
      if (st.dia < 0) st.dia = 0;
    }
    marcarDias();
  }
  function marcarDias() { btnDias.forEach(function (b, i) { b.setAttribute("aria-pressed", i === st.dia ? "true" : "false"); }); }
  function elegirDia(i) { st.dia = i; st.hora = null; marcarDias(); pintarHoras(); resumen(); }

  function pintarHoras() {
    var zona = document.getElementById("zona-horas");
    zona.innerHTML = "";
    var f = st.dias[st.dia], s = servSel();
    if (!s) return;
    document.getElementById("t-horas").textContent = "¿A qué hora el " + U.DL[f.getDay()].toLowerCase() + " " + f.getDate() + "?";
    var hs = U.horasDelDia(st.H, f, s.duracion_min, st.ocupado);
    if (!st.H[f.getDay()]) { zona.appendChild(el("p", "cerrado", "Ese día está cerrado. Prueba otro día.")); return; }
    if (!hs.some(function (h) { return h.libre; })) {
      zona.appendChild(el("p", "cerrado", "Ese día ya no quedan horas. Prueba otro día."));
      if (!st.mover) zona.appendChild(cajaEspera(f, s));
      return;
    }
    var grid = el("div", "horas");
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-label", "Escoge la hora");
    hs.forEach(function (h) {
      var b = el("button", "hora", U.corta(h.m));
      b.type = "button";
      b.setAttribute("aria-label", U.hhmm(h.m) + (h.libre ? "" : ", ocupado"));
      b.disabled = !h.libre;
      b.setAttribute("aria-pressed", st.hora === h.m ? "true" : "false");
      b.addEventListener("click", function () { st.hora = h.m; pintarHoras(); resumen(); });
      grid.appendChild(b);
    });
    zona.appendChild(grid);
  }
  function cajaEspera(f, s) {
    var c = leerCliente();
    var caja = el("form", "espera", "<p><b>¿Quieres ese día sí o sí?</b> Anótate en la lista de espera y, si alguien cancela, el barbero te escribe.</p>" +
      "<input name='n' type='text' autocomplete='name' maxlength='60' placeholder='Tu nombre' aria-label='Tu nombre'>" +
      "<input name='c' type='tel' inputmode='tel' autocomplete='tel' placeholder='Tu celular' aria-label='Tu celular'>" +
      "<button class='btn' type='submit'>Anótame para el " + U.DL[f.getDay()].toLowerCase() + " " + f.getDate() + "</button><p class='error' role='alert' hidden></p>");
    caja.n.value = c.nombre || ""; caja.c.value = c.cel || "";
    caja.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var b = caja.querySelector("button"), e = caja.querySelector(".error");
      b.disabled = true; b.textContent = "Anotando…";
      var r = await sb.rpc("mb_anotar_espera", { p_fecha: U.iso(f), p_servicio: s.id, p_nombre: caja.n.value.trim(), p_celular: caja.c.value });
      if (r.error) { e.hidden = false; e.textContent = r.error.message; b.disabled = false; b.textContent = "Anótame"; return; }
      guardarCliente(caja.n.value.trim(), caja.c.value.replace(/\D/g, ""));
      caja.innerHTML = "<p class='ok-esp'>¡Listo! Quedaste en la lista de espera del " + U.DL[f.getDay()].toLowerCase() + " " + f.getDate() + ". Si se libera una hora, el barbero te escribe por WhatsApp.</p>";
    });
    return caja;
  }
  function leerCliente() { try { return JSON.parse(localStorage.getItem("mb_cliente") || "null") || {}; } catch (e) { return {}; } }
  function guardarCliente(nombre, cel) { try { localStorage.setItem("mb_cliente", JSON.stringify({ nombre: nombre, cel: cel })); } catch (e) {} }

  function resumen() {
    var s = servSel(), f = st.dias[st.dia];
    if (!s) return;
    document.getElementById("r-serv").textContent = s.nombre + " · " + plata(s.precio);
    document.getElementById("r-det").textContent = st.hora != null ? U.DN[f.getDay()] + " " + f.getDate() + " " + U.MES[f.getMonth()] + " · " + U.hhmm(st.hora) : "Escoge la hora";
    document.getElementById("r-btn").disabled = st.hora == null || !st.abiertas;
    document.getElementById("r-btn").textContent = st.mover ? "Cambiar a esta hora" : "Confirmar";
  }
  function error(msg) {
    var e = document.getElementById("error");
    e.textContent = msg || "";
    e.hidden = !msg;
  }

  document.getElementById("form").addEventListener("submit", async function (ev) {
    ev.preventDefault();
    if (st.hora == null) return;
    if (st.mover) return moverCita();
    var nombre = document.getElementById("nombre").value.trim();
    var cel = document.getElementById("cel").value.replace(/\D/g, "");
    if (nombre.length < 2) { error("Escribe tu nombre."); document.getElementById("nombre").focus(); return; }
    if (cel.length === 12 && cel.indexOf("57") === 0) cel = cel.slice(2);
    if (!/^3\d{9}$/.test(cel)) { error("Escribe tu celular de 10 dígitos, ej. 300 123 4567."); document.getElementById("cel").focus(); return; }
    error("");
    var btn = document.getElementById("r-btn");
    btn.disabled = true;
    btn.textContent = "Reservando…";
    var s = servSel(), f = st.dias[st.dia], hora = st.hora;
    var r = await sb.rpc("mb_reservar_cita", { p_servicio: s.id, p_fecha: U.iso(f), p_inicio: U.aHora(hora), p_nombre: nombre, p_celular: cel, p_acepta: document.getElementById("ok-wa").checked });
    btn.textContent = "Confirmar";
    if (r.error) {
      error(r.error.message || "No se pudo reservar. Intenta otra vez.");
      await cargarOcupado(); st.hora = null; pintarHoras(); resumen(); pintarTabla();
      return;
    }
    guardarCliente(nombre, cel);
    if (r.data && r.data.token) guardarToken(r.data.token);
    var h = document.getElementById("hecho");
    h.innerHTML = "";
    var txt = "¡Listo, " + esc(nombre.split(" ")[0]) + "!";
    var det = esc(s.nombre) + " el " + U.DL[f.getDay()].toLowerCase() + " " + f.getDate() + " de " + U.MESL[f.getMonth()] + " a las " + U.hhmm(hora) + " Llega 5 minutos antes. Pagas en la barbería: " + plata(s.precio) + ". Si no puedes venir, la cancelas o la cambias desde el inicio de esta página.";
    var ok = el("div", "ok", "<h3>" + txt + "</h3><p>" + det + '</p><div class="acciones"><a class="btn small" href="#llegar">Cómo llegar</a></div>');
    if (MB.whatsapp) {
      var a = el("a", "btn small", "Avisarle al barbero");
      a.href = U.waLink(MB.whatsapp, "Hola, reservé " + s.nombre + " el " + U.DL[f.getDay()].toLowerCase() + " " + f.getDate() + " a las " + U.hhmm(hora) + ". Soy " + nombre + ".");
      a.target = "_blank"; a.rel = "noopener";
      ok.querySelector(".acciones").appendChild(a);
    }
    h.appendChild(ok);
    document.getElementById("form").hidden = true;
    h.scrollIntoView({ behavior: "smooth", block: "center" });
    await cargarOcupado(); st.hora = null; pintarHoras(); pintarTabla(); pintarMisCitas();
  });

  // ---------- tus citas: cancelar o cambiar ----------
  function leerTokens() { try { return JSON.parse(localStorage.getItem("mb_citas") || "[]"); } catch (e) { return []; } }
  function guardarTokens(t) { try { localStorage.setItem("mb_citas", JSON.stringify(t.slice(-10))); } catch (e) {} }
  function guardarToken(t) { var a = leerTokens().filter(function (x) { return x !== t; }); a.push(t); guardarTokens(a); }
  function quitarToken(t) { guardarTokens(leerTokens().filter(function (x) { return x !== t; })); }
  function fechaDe(c) { var f = U.deIso(c.fecha); return U.DL[f.getDay()] + " " + f.getDate() + " de " + U.MESL[f.getMonth()] + " · " + U.hhmm(U.aMin(c.inicio)); }

  async function pintarMisCitas() {
    var caja = document.getElementById("mis-citas");
    var tokens = leerTokens();
    if (!tokens.length) { caja.innerHTML = ""; return; }
    var r = await sb.rpc("mb_mis_citas", { p_tokens: tokens });
    if (r.error) return;
    var vivas = (r.data || []).filter(function (c) { return c.estado === "confirmada"; });
    var hoyIso = U.iso(U.hoy());
    guardarTokens(tokens.filter(function (t) { return (r.data || []).some(function (c) { return c.token === t && (c.estado === "confirmada" || c.fecha === hoyIso); }); }));
    caja.innerHTML = "";
    vivas.forEach(function (c) {
      var d = el("div", "mi-cita", "<small>Tu cita</small><b>" + esc(fechaDe(c)) + "</b><span>" + esc(c.servicio_nombre) + " · " + plata(c.precio) + "</span><div class='acc'></div><p class='msg' role='status' hidden></p>");
      var acc = d.querySelector(".acc"), msg = d.querySelector(".msg");
      if (!c.se_puede_cambiar) {
        msg.hidden = false;
        msg.textContent = "Ya falta muy poco: si no puedes venir, escríbele al barbero.";
        if (MB.whatsapp) { var w = el("a", "btn small", "Escribirle"); w.href = U.waLink(MB.whatsapp, "Hola, tengo cita " + fechaDe(c) + " y no voy a poder llegar."); w.target = "_blank"; w.rel = "noopener"; acc.appendChild(w); }
      } else {
        var bc = el("button", "btn small", "Cambiar hora"); bc.type = "button";
        bc.addEventListener("click", function () { empezarMover(c); });
        var bx = el("button", "btn small ghost", "Cancelar"); bx.type = "button";
        bx.addEventListener("click", async function () {
          if (!bx.dataset.seguro) { bx.dataset.seguro = "1"; bx.textContent = "Sí, cancelar"; bx.className = "btn small rojo"; msg.hidden = false; msg.textContent = "¿Seguro? La hora queda libre para otra persona."; return; }
          bx.disabled = true; bx.textContent = "Cancelando…";
          var x = await sb.rpc("mb_cancelar_cita", { p_token: c.token });
          if (x.error) { msg.textContent = x.error.message; bx.disabled = false; bx.textContent = "Sí, cancelar"; return; }
          quitarToken(c.token);
          d.innerHTML = "<small>Cita cancelada</small><span>Listo, cancelamos tu cita del " + esc(fechaDe(c)) + ". Cuando quieras, reservas otra.</span>";
          await cargarOcupado(); pintarHoras(); pintarTabla();
        });
        acc.appendChild(bc); acc.appendChild(bx);
      }
      caja.appendChild(d);
    });
  }

  function empezarMover(c) {
    st.mover = c;
    var i = st.serv.findIndex(function (s) { return s.id === c.servicio_id; });
    st.s = i < 0 ? 0 : i;
    st.hora = null;
    document.getElementById("moviendo").hidden = false;
    document.getElementById("moviendo-t").textContent = "Cambiando tu " + c.servicio_nombre + " del " + fechaDe(c);
    document.querySelectorAll(".dato-cli").forEach(function (x) { x.hidden = true; });
    location.hash = "reservar";
    nuevaReserva(); marcarChips(); pintarHoras(); resumen();
  }
  function dejarDeMover() {
    st.mover = null;
    document.getElementById("moviendo").hidden = true;
    document.querySelectorAll(".dato-cli").forEach(function (x) { x.hidden = false; });
    resumen();
  }
  document.getElementById("b-no-mover").addEventListener("click", function () { dejarDeMover(); location.hash = "inicio"; });

  async function moverCita() {
    var btn = document.getElementById("r-btn");
    btn.disabled = true; btn.textContent = "Cambiando…";
    var s = servSel(), f = st.dias[st.dia], hora = st.hora, viejo = st.mover;
    var r = await sb.rpc("mb_mover_cita", { p_token: viejo.token, p_fecha: U.iso(f), p_inicio: U.aHora(hora) });
    if (r.error) {
      error(r.error.message || "No se pudo cambiar. Intenta otra vez.");
      await cargarOcupado(); st.hora = null; pintarHoras(); resumen(); pintarTabla();
      return;
    }
    error("");
    quitarToken(viejo.token);
    if (r.data && r.data.token) guardarToken(r.data.token);
    dejarDeMover();
    var h = document.getElementById("hecho");
    h.innerHTML = "";
    h.appendChild(el("div", "ok", "<h3>¡Cita cambiada!</h3><p>Ahora es el " + U.DL[f.getDay()].toLowerCase() + " " + f.getDate() + " de " + U.MESL[f.getMonth()] + " a las " + U.hhmm(hora) + ". Ya le avisamos al barbero.</p><div class='acciones'><a class='btn small' href='#inicio'>Listo</a></div>"));
    document.getElementById("form").hidden = true;
    h.scrollIntoView({ behavior: "smooth", block: "center" });
    await cargarOcupado(); st.hora = null; pintarHoras(); pintarTabla(); pintarMisCitas();
  }

  // ---------- instalar la app ----------
  var promptInstalar = null;
  var instalada = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone;
  var esIos = /iP(hone|ad|od)/.test(navigator.userAgent);
  if (!instalada) document.getElementById("instalar").hidden = false;
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); promptInstalar = e; });
  window.addEventListener("appinstalled", function () { document.getElementById("instalar").hidden = true; });
  document.getElementById("b-instalar").addEventListener("click", async function () {
    if (promptInstalar) {
      promptInstalar.prompt();
      var r = await promptInstalar.userChoice;
      promptInstalar = null;
      if (r.outcome === "accepted") document.getElementById("instalar").hidden = true;
      return;
    }
    var como = document.getElementById("instalar-como");
    como.hidden = false;
    como.textContent = esIos
      ? "En iPhone: toca el botón Compartir (el cuadrito con la flecha hacia arriba) y luego \"Agregar a inicio\"."
      : "Toca el menú ⋮ del navegador y luego \"Instalar app\" o \"Agregar a la pantalla principal\".";
  });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});

  function recordarCliente() {
    var c = leerCliente();
    document.getElementById("nombre").value = c.nombre || ""; document.getElementById("cel").value = c.cel || "";
  }

  // ---------- tabla de disponibilidad ----------
  function pintarTabla() {
    var tabla = document.getElementById("tabla");
    tabla.innerHTML = "";
    tabla.appendChild(el("div", "hr", ""));
    for (var c = 0; c < 7; c++) {
      var fd = st.dias[c];
      tabla.appendChild(el("div", "cab" + (c === 0 ? " hoy" : ""), (c === 0 ? "Hoy" : U.DN[fd.getDay()]) + "<b>" + fd.getDate() + "</b>"));
    }
    // rango de horas: desde la apertura más temprana hasta el cierre más tarde
    var abre = 24, cierra = 0;
    for (var d = 0; d < 7; d++) if (st.H[d]) { abre = Math.min(abre, Math.floor(st.H[d].abre / 60)); cierra = Math.max(cierra, Math.ceil(st.H[d].cierra / 60)); }
    for (var hr = abre; hr < cierra; hr++) {
      var ini = hr * 60, fin = ini + 60;
      tabla.appendChild(el("div", "hr", U.corta(ini).replace(":00", "") + (hr < 12 ? "a" : "p")));
      for (var c2 = 0; c2 < 7; c2++) celda(c2, ini, fin, tabla);
    }
    var hd = document.getElementById("horas-dia");
    hd.innerHTML = "";
    [1, 2, 3, 4, 5, 6, 0].forEach(function (d) {
      var h = st.H[d];
      hd.appendChild(el("span", "", "<b>" + U.DL[d] + "</b> " + (h ? U.corta(h.abre) + " – " + U.corta(h.cierra) + (h.cierra >= 720 ? " p. m." : "") : "cerrado")));
    });
  }
  function celda(c, ini, fin, tabla) {
    var fd = st.dias[c], h = st.H[fd.getDay()];
    var estado = "cerrada", nombre = "cerrado";
    if (h && ini < h.cierra && fin > h.abre) {
      var desc = h.descansos.some(function (d) { return ini >= d[0] - 30 && fin <= d[1] + 30 && U.cruza(ini, fin, d[0], d[1]); });
      var slots = U.horasDelDia(st.H, fd, 40, st.ocupado).filter(function (s) { return s.m >= ini && s.m < fin; });
      if (slots.some(function (s) { return s.libre; })) { estado = "libre"; nombre = "libre"; }
      else if (desc) { estado = "descanso"; nombre = "descanso"; }
      else { estado = "ocupada"; nombre = "ocupado"; }
    }
    var etiqueta = U.DL[fd.getDay()] + " " + fd.getDate() + ", " + U.hhmm(ini) + ": " + nombre;
    var e;
    if (estado === "libre") {
      e = el("a", "celda c-libre");
      e.href = "#reservar";
      e.addEventListener("click", function () { st.dia = c; st.hora = null; marcarDias(); pintarHoras(); resumen(); });
    } else e = el("span", "celda c-" + estado);
    e.setAttribute("aria-label", etiqueta);
    e.title = etiqueta;
    tabla.appendChild(e);
  }

  // ---------- mapa dibujado del conjunto ----------
  var ruta = document.getElementById("ruta"), yo = document.getElementById("yo"), pin = document.getElementById("pin");
  var pasos = Array.prototype.slice.call(document.querySelectorAll(".paso"));
  var marcas = [0, 0.1, 0.45, 0.97];
  var largo = ruta.getTotalLength();
  ruta.style.strokeDasharray = largo;
  var quieto = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function dibujar(p) {
    p = Math.max(0, Math.min(1, p));
    ruta.style.strokeDashoffset = largo * (1 - p);
    var pt = ruta.getPointAtLength(largo * p);
    yo.setAttribute("cx", pt.x); yo.setAttribute("cy", pt.y);
    pasos.forEach(function (li, j) { li.classList.toggle("on", p >= marcas[j]); });
  }
  var anim = null;
  function recorrer() {
    if (anim) cancelAnimationFrame(anim);
    if (quieto) { dibujar(1); return; }
    var t0 = null, dur = 3800;
    dibujar(0);
    function paso(t) {
      if (t0 == null) t0 = t + 350;
      var p = Math.max(0, (t - t0) / dur);
      var e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      dibujar(e);
      if (p < 1) anim = requestAnimationFrame(paso);
      else { pin.classList.remove("llego"); void pin.getBBox(); pin.classList.add("llego"); }
    }
    anim = requestAnimationFrame(paso);
  }
  document.getElementById("repetir").addEventListener("click", recorrer);
  dibujar(1);

  // ---------- mapa real con la ubicación del cliente ----------
  var mapa = null;
  document.getElementById("b-ubic").addEventListener("click", function () {
    var msg = document.getElementById("ubic-msg");
    if (!navigator.geolocation) { msg.textContent = "Tu celular no deja compartir la ubicación. Usa el botón de Google Maps."; return; }
    msg.textContent = "Buscando dónde estás…";
    navigator.geolocation.getCurrentPosition(function (pos) {
      trazar(pos.coords.latitude, pos.coords.longitude);
    }, function () {
      msg.textContent = "No pudimos ver tu ubicación. Dale permiso en el navegador o usa el botón de Google Maps.";
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });
  async function trazar(lat, lng) {
    var msg = document.getElementById("ubic-msg"), info = document.getElementById("ruta-info");
    var caja = document.getElementById("mapa-real");
    caja.hidden = false;
    var D = MB.destino;
    if (!mapa) {
      mapa = L.map(caja, { zoomControl: false, attributionControl: true });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(mapa);
    } else mapa.eachLayer(function (l) { if (!(l instanceof L.TileLayer)) mapa.removeLayer(l); });
    L.marker([lat, lng], { icon: L.divIcon({ className: "", html: '<div class="yo-punto"></div>', iconSize: [18, 18] }) }).addTo(mapa);
    L.marker([D.lat, D.lng], { icon: L.divIcon({ className: "", html: '<svg width="34" height="44" viewBox="0 0 40 52"><path d="M20 50C8 36 2 28 2 19a18 18 0 0 1 36 0c0 9-6 17-18 31z" fill="#E0322B" stroke="#141A33" stroke-width="3"/><circle cx="20" cy="19" r="7" fill="#FBFAF6"/></svg>', iconSize: [34, 44], iconAnchor: [17, 44] }) }).addTo(mapa);
    mapa.fitBounds([[lat, lng], [D.lat, D.lng]], { padding: [40, 40] });
    msg.textContent = "Calculando la ruta…";
    try {
      var url = "https://router.project-osrm.org/route/v1/driving/" + lng + "," + lat + ";" + D.lng + "," + D.lat + "?overview=full&geometries=geojson";
      var r = await fetch(url);
      var j = await r.json();
      if (!j.routes || !j.routes.length) throw new Error("sin ruta");
      var ruta = j.routes[0];
      var pts = ruta.geometry.coordinates.map(function (c) { return [c[1], c[0]]; });
      var km = (ruta.distance / 1000), min = Math.max(1, Math.round(ruta.duration / 60));
      info.hidden = false;
      info.textContent = (km < 1 ? Math.round(ruta.distance) + " m" : km.toFixed(1) + " km") + " · unos " + min + " min en carro o moto";
      msg.textContent = "Esta es tu ruta hasta el conjunto. Al llegar, sigue el mapa de abajo.";
      var linea = L.polyline([], { color: "#E0322B", weight: 6, opacity: .95, lineCap: "round" }).addTo(mapa);
      mapa.fitBounds(L.latLngBounds(pts), { padding: [40, 40] });
      if (quieto) { linea.setLatLngs(pts); return; }
      var t0 = null, dur = 2600;
      function paso(t) {
        if (t0 == null) t0 = t;
        var p = Math.min(1, (t - t0) / dur);
        linea.setLatLngs(pts.slice(0, Math.max(2, Math.round(pts.length * p))));
        if (p < 1) requestAnimationFrame(paso);
      }
      requestAnimationFrame(paso);
    } catch (e) {
      msg.textContent = "No pudimos calcular la ruta. Usa el botón de Google Maps.";
      L.polyline([[lat, lng], [D.lat, D.lng]], { color: "#E0322B", weight: 4, dashArray: "6 10" }).addTo(mapa);
    }
  }

  // ---------- navegación ----------
  var VISTAS = ["inicio", "reservar", "llegar"];
  function mostrar() {
    var v = (location.hash || "").replace("#", "");
    if (VISTAS.indexOf(v) < 0) v = "inicio";
    VISTAS.forEach(function (n) {
      var caja = document.getElementById("v-" + n), antes = caja.hidden;
      caja.hidden = n !== v;
      if (!caja.hidden && antes) { caja.style.animation = "none"; void caja.offsetWidth; caja.style.animation = ""; }
    });
    document.querySelectorAll(".nav [data-v]").forEach(function (a) {
      if (a.getAttribute("data-v") === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    window.scrollTo(0, 0);
    if (v !== "reservar" && st.mover) dejarDeMover();
    if (v === "reservar") { marcarChips(); if (document.getElementById("form").hidden) nuevaReserva(); }
    if (v === "llegar") { recorrer(); if (mapa) setTimeout(function () { mapa.invalidateSize(); }, 50); }
  }
  function nuevaReserva() { document.getElementById("form").hidden = false; document.getElementById("hecho").innerHTML = ""; }
  window.addEventListener("hashchange", mostrar);
  mostrar();

  var qc = /[?&]cita=([0-9a-f-]{36})/i.exec(location.search);
  if (qc) { guardarToken(qc[1].toLowerCase()); history.replaceState(null, "", location.pathname + location.hash); }

  cargar().then(function () {
    document.getElementById("reservas-cerradas").hidden = st.abiertas;
    pintarInicio(); pintarChips(); pintarDias(); pintarHoras(); resumen(); pintarTabla(); recordarCliente(); pintarMisCitas();
  }).catch(function () {
    document.getElementById("lista-serv").innerHTML = '<p class="cargando">No pudimos cargar los servicios. Revisa tu internet y vuelve a abrir la página.</p>';
  });
})();
