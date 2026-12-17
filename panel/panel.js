// Panel del barbero de Mr. Braids: agenda, clientes, caja y ajustes, conectado a Supabase.
(function () {
  var sb = supabase.createClient(MB.url, MB.llave, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  var el = U.el, esc = U.esc, plata = U.plata;
  var HOY = U.hoy();
  var st = { serv: [], H: {}, horario: [], descansos: [], config: {}, dia: HOY, clientes: [], filtro: "todos", periodo: "dia", listo: false };
  var wa = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2E9E5B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 20.5l1.6-5.4A8.4 8.4 0 1 1 21 11.5z"/></svg>';

  // ---------- hoja (ventana de abajo) ----------
  var hoja = document.getElementById("hoja");
  function abrirHoja(titulo, html) {
    document.getElementById("hoja-t").textContent = titulo;
    var c = document.getElementById("hoja-c");
    c.innerHTML = html;
    if (!hoja.open) hoja.showModal();
    return c;
  }
  function cerrarHoja() { if (hoja.open) hoja.close(); }
  hoja.addEventListener("click", function (e) { if (e.target === hoja) cerrarHoja(); });
  function avisar(caja, texto, bien) {
    var m = caja.querySelector(".msg") || caja.appendChild(el("p", "msg"));
    m.className = "msg " + (bien ? "bien" : "mal");
    m.textContent = texto;
    m.hidden = false;
  }

  // ---------- entrar ----------
  function msgEntrar(texto, bien) {
    var m = document.getElementById("entrar-msg");
    m.hidden = false; m.className = "msg " + (bien ? "bien" : "mal"); m.textContent = texto;
  }
  document.getElementById("f-entrar").addEventListener("submit", async function (e) {
    e.preventDefault();
    var b = this.querySelector("button[type=submit]");
    b.disabled = true; b.textContent = "Entrando…";
    var r = await sb.auth.signInWithPassword({ email: document.getElementById("u").value.trim(), password: document.getElementById("p").value });
    b.disabled = false; b.textContent = "Entrar";
    if (r.error) {
      msgEntrar(/invalid/i.test(r.error.message)
        ? "Correo o contraseña incorrectos. Si es tu primera vez, toca \"Primera vez u olvidé la contraseña\"."
        : "No se pudo entrar: " + r.error.message);
      return;
    }
    document.getElementById("p").value = "";
    // onAuthStateChange("SIGNED_IN") arranca el panel.
  });
  // Primera vez u olvido: llega un enlace al correo; al abrirlo se crea la contraseña.
  document.getElementById("b-primera").addEventListener("click", async function () {
    var u = document.getElementById("u");
    var correo = u.value.trim();
    if (!u.checkValidity() || !correo) { u.focus(); msgEntrar("Escribe primero tu correo."); return; }
    var b = this;
    b.disabled = true; b.textContent = "Enviando…";
    var r = await sb.auth.signInWithOtp({ email: correo, options: { emailRedirectTo: location.origin + location.pathname + "?clave=1" } });
    b.disabled = false; b.textContent = "Primera vez u olvidé la contraseña";
    if (r.error) { msgEntrar("No se pudo enviar: " + r.error.message); return; }
    msgEntrar("Te llegó un enlace a " + correo + ". Ábrelo en este celular y ahí creas tu contraseña.", true);
  });
  function pedirClave() {
    ver("entrar");
    document.getElementById("f-entrar").hidden = true;
    document.getElementById("f-clave").hidden = false;
    document.getElementById("c1").focus();
  }
  document.getElementById("f-clave").addEventListener("submit", async function (e) {
    e.preventDefault();
    var a = document.getElementById("c1").value, z = document.getElementById("c2").value;
    var m = document.getElementById("clave-msg");
    m.hidden = false; m.className = "msg mal";
    if (a.length < 8) { m.textContent = "Mínimo 8 caracteres."; return; }
    if (a !== z) { m.textContent = "Las dos contraseñas no son iguales."; return; }
    var r = await sb.auth.updateUser({ password: a });
    if (r.error) { m.textContent = "No se pudo guardar: " + r.error.message; return; }
    document.getElementById("c1").value = ""; document.getElementById("c2").value = "";
    history.replaceState(null, "", location.pathname + "#agenda");
    document.getElementById("f-clave").hidden = true;
    document.getElementById("f-entrar").hidden = false;
    m.hidden = true;
    arrancar();
  });
  document.getElementById("b-cambiar-clave").addEventListener("click", function () {
    history.replaceState(null, "", location.pathname + "?clave=1");
    pedirClave();
  });
  document.getElementById("b-salir").addEventListener("click", async function () { await sb.auth.signOut(); location.hash = ""; st.listo = false; arrancar(); });

  async function arrancar() {
    var s = (await sb.auth.getSession()).data.session;
    if (!s) return ver("entrar");
    if (/[?&]clave=1/.test(location.search)) {
      var a0 = await sb.rpc("mb_es_admin");
      if (a0.data) return pedirClave();
    }
    var adm = await sb.rpc("mb_es_admin");
    if (!adm.data) {
      ver("entrar");
      var m = document.getElementById("entrar-msg");
      m.hidden = false; m.className = "msg mal";
      m.textContent = "El correo " + s.user.email + " no tiene acceso a este panel. Entra con el correo del barbero.";
      await sb.auth.signOut();
      return;
    }
    var qd = /[?&]dia=(\d{4})-(\d{2})-(\d{2})/.exec(location.search);
    if (qd) { st.dia = new Date(+qd[1], qd[2] - 1, +qd[3]); history.replaceState(null, "", location.pathname + location.hash); }
    await cargarBase();
    st.listo = true;
    prepararPush();
    if (!/^#(agenda|clientes|caja|mas)$/.test(location.hash)) location.hash = "agenda";
    mostrar();
    cargarClientes();
  }

  async function cargarBase() {
    var r = await Promise.all([
      sb.from("mb_servicios").select("*").order("orden"),
      sb.from("mb_horario").select("*").order("dia"),
      sb.from("mb_descansos").select("*").order("dia"),
      sb.from("mb_config").select("*")
    ]);
    st.serv = r[0].data || [];
    st.horario = r[1].data || [];
    st.descansos = r[2].data || [];
    st.H = U.armarHorario(st.horario, st.descansos);
    st.config = {};
    (r[3].data || []).forEach(function (c) { st.config[c.clave] = c.valor; });
  }
  function servPorId(id) { return st.serv.filter(function (s) { return s.id === id; })[0]; }

  // ---------- agenda ----------
  document.getElementById("fecha-hoy").textContent = "Hoy, " + U.DL[HOY.getDay()].toLowerCase() + " " + HOY.getDate() + " de " + U.MESL[HOY.getMonth()];
  function pintarDias() {
    var caja = document.getElementById("dias");
    caja.innerHTML = "";
    for (var i = -1; i < 14; i++) {
      (function (f, i) {
        var b = el("button", "dia", "<span>" + (i === 0 ? "Hoy" : i === -1 ? "Ayer" : U.DN[f.getDay()]) + "</span><b>" + f.getDate() + "</b>");
        b.type = "button";
        if (!st.H[f.getDay()]) b.style.borderStyle = "dashed";
        b.setAttribute("aria-pressed", U.iso(f) === U.iso(st.dia) ? "true" : "false");
        b.setAttribute("aria-label", U.DL[f.getDay()] + " " + f.getDate() + (st.H[f.getDay()] ? "" : ", cerrado"));
        b.addEventListener("click", function () { st.dia = f; pintarDias(); cargarAgenda(); });
        caja.appendChild(b);
        if (U.iso(f) === U.iso(st.dia) && i > 2) setTimeout(function () { b.scrollIntoView({ inline: "center", block: "nearest" }); }, 0);
      })(U.sumaDias(HOY, i), i);
    }
  }

  async function cargarAgenda() {
    var f = U.iso(st.dia);
    var r = await Promise.all([
      sb.from("mb_citas").select("id,fecha,inicio,fin,precio,estado,origen,cancelada_por,servicio_nombre,cliente_id,mb_clientes(nombre,celular)").eq("fecha", f).order("inicio"),
      sb.from("mb_bloqueos").select("*").eq("fecha", f).order("inicio"),
      sb.from("mb_espera").select("*").eq("fecha", f).eq("estado", "esperando").order("creado")
    ]);
    pintarAgenda(r[0].data || [], r[1].data || []);
    pintarEsperaDia(r[2].data || []);
  }

  function pintarAgenda(citas, bloqueos) {
    var caja = document.getElementById("citas");
    caja.innerHTML = "";
    var f = st.dia, h = st.H[f.getDay()];
    var esHoy = U.iso(f) === U.iso(HOY);
    document.getElementById("t-agenda").textContent = esHoy ? "Agenda de hoy" : U.DL[f.getDay()] + " " + f.getDate();
    var activas = citas.filter(function (c) { return c.estado !== "cancelada"; });
    var ocup = activas.filter(function (c) { return c.estado !== "no_vino"; }).map(function (c) { return { fecha: c.fecha, inicio: c.inicio, fin: c.fin }; })
      .concat(bloqueos.map(function (b) { return { fecha: b.fecha, inicio: b.inicio, fin: b.fin }; }));
    var libres = h ? U.horasDelDia(st.H, f, 40, ocup).filter(function (x) { return x.libre; }) : [];
    document.getElementById("k-citas").textContent = activas.filter(function (c) { return c.estado !== "no_vino"; }).length;
    document.getElementById("k-plata").textContent = corto(activas.filter(function (c) { return c.estado === "confirmada"; }).reduce(function (a, c) { return a + c.precio; }, 0));
    document.getElementById("k-libres").textContent = libres.length;

    var items = [];
    citas.forEach(function (c) { items.push({ t: "cita", m: U.aMin(c.inicio), c: c }); });
    bloqueos.forEach(function (b) { items.push({ t: "bloq", m: U.aMin(b.inicio), b: b }); });
    if (h) h.descansos.forEach(function (d) { items.push({ t: "desc", m: d[0], d: d }); });
    libres.forEach(function (x) { items.push({ t: "libre", m: x.m }); });
    items.sort(function (a, b) { return a.m - b.m; });

    if (!h && !citas.length) { caja.appendChild(el("p", "vacio", "Este día está cerrado. Si vas a abrir, cámbialo en Más → Horario.")); return; }
    if (!items.length) { caja.appendChild(el("p", "vacio", "No hay nada para este día.")); return; }
    var ahora = U.ahoraMin(), marcoAhora = false;
    items.forEach(function (it) {
      var fila = el("div", "cita");
      fila.appendChild(el("div", "h", U.corta(it.m) + "<small>" + (it.m >= 720 ? "p. m." : "a. m.") + "</small>"));
      var card;
      if (it.t === "libre") {
        fila.classList.add("libre");
        card = el("div", "card", "<div class='fila'><b>Hora libre</b><button class='btn small ghost' type='button'>Agendar aquí</button></div>");
        card.querySelector("button").addEventListener("click", function () { hojaNueva(it.m); });
      } else if (it.t === "desc") {
        fila.classList.add("bloq");
        card = el("div", "card", "<div class='fila'><b>Descanso</b></div><span class='serv'>" + U.hhmm(it.d[0]) + " – " + U.hhmm(it.d[1]) + "</span>");
      } else if (it.t === "bloq") {
        fila.classList.add("bloq");
        card = el("div", "card", "<div class='fila'><b>" + esc(it.b.motivo || "Hora bloqueada") + "</b><button class='btn small ghost' type='button'>Quitar</button></div><span class='serv'>" + U.hhmm(U.aMin(it.b.inicio)) + " – " + U.hhmm(U.aMin(it.b.fin)) + "</span>");
        card.querySelector("button").addEventListener("click", async function () { await sb.from("mb_bloqueos").delete().eq("id", it.b.id); cargarAgenda(); });
      } else {
        var c = it.c, k = c.mb_clientes || {};
        var ini = U.aMin(c.inicio), fin = U.aMin(c.fin);
        var esAhora = esHoy && c.estado === "confirmada" && !marcoAhora && ahora >= ini - 15 && ahora < fin + 20;
        if (esAhora) marcoAhora = true;
        var est = { atendida: ["e-hecha", "Atendido"], confirmada: [esAhora ? "e-prox" : "e-prox", esAhora ? "Ahora" : "Confirmada"], no_vino: ["e-novino", "No vino"], cancelada: ["e-cancel", c.cancelada_por === "cliente" ? "La canceló" : c.cancelada_por === "cambio" ? "Cambió de hora" : "Cancelada"] }[c.estado];
        if (c.estado === "atendida") fila.classList.add("hecha");
        if (c.estado === "cancelada") fila.classList.add("cancelada");
        if (esAhora) fila.classList.add("ahora");
        card = el("div", "card", "<div class='fila'><b>" + esc(k.nombre || "Cliente") + "</b><span class='estado " + est[0] + "'>" + est[1] + "</span></div><span class='serv'>" + esc(c.servicio_nombre) + " · " + plata(c.precio) + (c.origen === "manual" ? " · a mano" : "") + "</span>");
        var acc = el("div", "acciones");
        if (c.estado === "confirmada") {
          acc.appendChild(boton("Atendido · cobrar", "btn small verde", function () { estado(c, "atendida"); }));
          acc.appendChild(boton("No vino", "btn small ghost", function () { estado(c, "no_vino"); }));
          acc.appendChild(boton("Cancelar", "btn small ghost", function () { if (confirm("¿Cancelar la cita de " + (k.nombre || "este cliente") + "? Se borra y la hora queda libre.")) borrarCita(c); }));
        } else {
          acc.appendChild(boton("Deshacer", "btn small ghost", function () { estado(c, "confirmada"); }));
        }
        if (k.celular) {
          var a = el("a", "btn small ghost", wa);
          a.href = U.waLink(k.celular, "Hola " + (k.nombre || "").split(" ")[0] + ", te escribo de Mr. Braids por tu cita de " + c.servicio_nombre + " a las " + U.hhmm(ini) + ".");
          a.target = "_blank"; a.rel = "noopener";
          a.setAttribute("aria-label", "Escribirle a " + (k.nombre || "cliente") + " por WhatsApp");
          acc.appendChild(a);
        }
        card.appendChild(acc);
      }
      fila.appendChild(card);
      caja.appendChild(fila);
    });
  }
  function boton(txt, cls, fn) { var b = el("button", cls, txt); b.type = "button"; b.addEventListener("click", fn); return b; }
  function corto(v) { return v >= 1000 ? "$" + Math.round(v / 1000) + "k" : plata(v); }
  async function borrarCita(c) {
    var r = await sb.from("mb_citas").delete().eq("id", c.id);
    if (r.error) { alert("No se pudo cancelar: " + r.error.message); return; }
    cargarAgenda(); cargarClientes();
  }
  async function estado(c, nuevo) {
    var r = await sb.from("mb_citas").update({ estado: nuevo }).eq("id", c.id);
    if (r.error) { alert("No se pudo cambiar: " + r.error.message); return; }
    cargarAgenda(); cargarClientes();
  }

  // nueva cita a mano
  document.getElementById("b-nueva").addEventListener("click", function () { hojaNueva(null); });
  function opcionesServ(sel) { return st.serv.filter(function (s) { return s.activo; }).map(function (s) { return "<option value='" + s.id + "'" + (s.id === sel ? " selected" : "") + ">" + esc(s.nombre) + " · " + plata(s.precio) + "</option>"; }).join(""); }
  function hojaNueva(min) {
    var c = abrirHoja("Nueva cita",
      "<form id='f-nueva'>" +
      "<div class='campo'><label for='n-nom'>Nombre</label><input id='n-nom' required maxlength='60' autocomplete='off'></div>" +
      "<div class='campo'><label for='n-cel'>Celular</label><input id='n-cel' type='tel' inputmode='tel' placeholder='300 000 0000'></div>" +
      "<div class='campo'><label for='n-serv'>Servicio</label><select id='n-serv'>" + opcionesServ(st.serv[0] && st.serv[0].id) + "</select></div>" +
      "<div class='fila2'><div class='campo'><label for='n-fecha'>Día</label><input id='n-fecha' type='date' value='" + U.iso(st.dia) + "'></div>" +
      "<div class='campo'><label for='n-hora'>Hora</label><input id='n-hora' type='time' step='300' value='" + (min != null ? U.aHora(min) : U.aHora(Math.ceil(U.ahoraMin() / 10) * 10 % 1440)) + "'></div></div>" +
      "<div class='botones'><button class='btn ghost' type='button' id='n-x'>Cancelar</button><button class='btn rojo' type='submit'>Guardar cita</button></div></form>");
    c.querySelector("#n-x").addEventListener("click", cerrarHoja);
    c.querySelector("#f-nueva").addEventListener("submit", async function (e) {
      e.preventDefault();
      var nom = c.querySelector("#n-nom").value.trim();
      var cel = c.querySelector("#n-cel").value.replace(/\D/g, "");
      if (cel.length === 12 && cel.indexOf("57") === 0) cel = cel.slice(2);
      var s = servPorId(+c.querySelector("#n-serv").value);
      var fecha = c.querySelector("#n-fecha").value, hora = c.querySelector("#n-hora").value;
      if (nom.length < 2) return avisar(c, "Escribe el nombre.");
      if (cel && !/^3\d{9}$/.test(cel)) return avisar(c, "El celular debe tener 10 dígitos y empezar por 3, o déjalo vacío.");
      if (!fecha || !hora) return avisar(c, "Escoge día y hora.");
      var ini = U.aMin(hora), fin = ini + s.duracion_min;
      var ch = await sb.rpc("mb_ocupado", { p_desde: fecha, p_dias: 0 });
      var choca = (ch.data || []).some(function (o) { return o.fecha === fecha && U.cruza(ini, fin, U.aMin(o.inicio), U.aMin(o.fin)); });
      if (choca && !confirm("Esa hora se cruza con otra cita o un bloqueo. ¿Guardarla igual?")) return;
      var cliId = null;
      if (cel) {
        var ex = await sb.from("mb_clientes").select("id").eq("celular", cel).maybeSingle();
        if (ex.data) cliId = ex.data.id;
        else {
          var nu = await sb.from("mb_clientes").insert({ nombre: nom, celular: cel }).select("id").single();
          if (nu.error) return avisar(c, nu.error.message);
          cliId = nu.data.id;
        }
      } else {
        var sc = await sb.from("mb_clientes").insert({ nombre: nom, celular: "sin-" + Date.now() }).select("id").single();
        if (sc.error) return avisar(c, sc.error.message);
        cliId = sc.data.id;
      }
      var r = await sb.from("mb_citas").insert({ cliente_id: cliId, servicio_id: s.id, servicio_nombre: s.nombre, fecha: fecha, inicio: U.aHora(ini), fin: U.aHora(fin % 1440), precio: s.precio, origen: "manual" });
      if (r.error) return avisar(c, r.error.message);
      cerrarHoja();
      st.dia = U.deIso(fecha); pintarDias(); cargarAgenda(); cargarClientes();
    });
  }

  // bloquear hora
  document.getElementById("b-bloq").addEventListener("click", function () {
    var m = Math.ceil(U.ahoraMin() / 10) * 10 % 1440;
    var c = abrirHoja("Bloquear hora",
      "<form id='f-bloq'><p class='mini'>Nadie podrá reservar en ese rato.</p>" +
      "<div class='campo'><label for='b-fecha'>Día</label><input id='b-fecha' type='date' value='" + U.iso(st.dia) + "'></div>" +
      "<div class='fila2'><div class='campo'><label for='b-ini'>Desde</label><input id='b-ini' type='time' value='" + U.aHora(m) + "'></div>" +
      "<div class='campo'><label for='b-fin'>Hasta</label><input id='b-fin' type='time' value='" + U.aHora(Math.min(m + 60, 1439)) + "'></div></div>" +
      "<div class='campo'><label for='b-mot'>Motivo (opcional)</label><input id='b-mot' maxlength='60' placeholder='Ej: Almuerzo, diligencia'></div>" +
      "<label class='check' style='display:flex;gap:8px;font-weight:700'><input type='checkbox' id='b-todo'> Todo el día</label>" +
      "<div class='botones'><button class='btn ghost' type='button' id='b-x'>Cancelar</button><button class='btn rojo' type='submit'>Bloquear</button></div></form>");
    c.querySelector("#b-x").addEventListener("click", cerrarHoja);
    c.querySelector("#f-bloq").addEventListener("submit", async function (e) {
      e.preventDefault();
      var todo = c.querySelector("#b-todo").checked;
      var ini = todo ? "00:00" : c.querySelector("#b-ini").value, fin = todo ? "23:59" : c.querySelector("#b-fin").value;
      if (!ini || !fin || U.aMin(fin) <= U.aMin(ini)) return avisar(c, "La hora final debe ser después de la inicial.");
      var fecha = c.querySelector("#b-fecha").value;
      var r = await sb.from("mb_bloqueos").insert({ fecha: fecha, inicio: ini, fin: fin, motivo: c.querySelector("#b-mot").value.trim() || (todo ? "Día bloqueado" : null) });
      if (r.error) return avisar(c, r.error.message);
      cerrarHoja();
      st.dia = U.deIso(fecha); pintarDias(); cargarAgenda();
    });
  });

  // ---------- clientes ----------
  var FIL = [["todos", "Todos"], ["perdidos", "Hace rato no vienen"], ["frec", "Más fieles"], ["nuevos", "Nuevos"]];
  var cajaFil = document.getElementById("filtros");
  FIL.forEach(function (f) {
    var b = el("button", "filtro", f[1]);
    b.type = "button";
    b.setAttribute("aria-pressed", f[0] === st.filtro ? "true" : "false");
    b.addEventListener("click", function () { st.filtro = f[0]; Array.prototype.forEach.call(cajaFil.children, function (x) { x.setAttribute("aria-pressed", "false"); }); b.setAttribute("aria-pressed", "true"); pintarClientes(); });
    cajaFil.appendChild(b);
  });
  function diasDesde(fecha) { return fecha ? Math.round((HOY - U.deIso(fecha)) / 86400000) : null; }
  function diasExtranar() { return (st.config.mensajes && st.config.mensajes.dias_extranamos) || 28; }
  function esPerdido(k) { var d = diasDesde(k.ultima); return d != null && d >= diasExtranar() && !k.proxima; }
  async function cargarClientes() {
    var r = await sb.from("mb_resumen_clientes").select("*").order("ultima", { ascending: false, nullsFirst: false });
    st.clientes = (r.data || []).filter(function (k) { return k.celular.indexOf("sin-") !== 0 || k.visitas > 0; });
    var perdidos = st.clientes.filter(esPerdido);
    var badge = document.getElementById("badge");
    badge.hidden = !perdidos.length; badge.textContent = perdidos.length;
    var av = document.getElementById("aviso-perdidos");
    av.hidden = !perdidos.length;
    document.getElementById("n-perdidos").textContent = perdidos.length + (perdidos.length === 1 ? " no viene" : " no vienen") + " hace +" + diasExtranar() + " días";
    cajaFil.firstChild.textContent = "Todos (" + st.clientes.length + ")";
    pintarClientes();
  }
  function pintarClientes() {
    var q = document.getElementById("buscar").value.trim().toLowerCase();
    var cont = document.getElementById("clientes");
    cont.innerHTML = "";
    var lista = st.clientes.filter(function (k) {
      if (q && k.nombre.toLowerCase().indexOf(q) < 0 && k.celular.indexOf(q.replace(/\D/g, "") || "~") < 0) return false;
      if (st.filtro === "perdidos") return esPerdido(k);
      if (st.filtro === "frec") return k.visitas >= 5;
      if (st.filtro === "nuevos") return k.visitas <= 1;
      return true;
    });
    if (st.filtro === "frec") lista.sort(function (a, b) { return b.visitas - a.visitas; });
    if (!lista.length) { cont.appendChild(el("p", "vacio", st.clientes.length ? "Nadie con ese filtro." : "Todavía no hay clientes. Se guardan solos cuando alguien reserva en la página.")); return; }
    lista.forEach(function (k) {
      var ini = k.nombre.split(" ").map(function (p) { return p[0] || ""; }).join("").slice(0, 2).toUpperCase();
      var d = diasDesde(k.ultima);
      var cuando = k.ultima == null ? (k.proxima ? "Primera cita el " + fechaCorta(k.proxima) : "Aún no ha venido") : d === 0 ? "Vino hoy" : d === 1 ? "Vino ayer" : "Hace " + d + " días";
      var sellos = "", n = k.visitas % 10;
      var regalo = k.visitas > 0 && n === 0;
      for (var s = 0; s < 10; s++) sellos += "<i class='" + (regalo || s < n ? "on" : "") + "'></i>";
      var fila = el("div", "cli",
        "<div class='ava' aria-hidden='true'>" + esc(ini) + "</div><div><b>" + esc(k.nombre) + "</b><span class='" + (esPerdido(k) ? "tarde" : "") + "'>" + cuando + "</span><span> · " + k.visitas + (k.visitas === 1 ? " visita" : " visitas") + (k.faltas ? " · " + k.faltas + " faltas" : "") + "</span>" +
        "<div class='sellos' aria-label='" + (regalo ? "10" : n) + " de 10 sellos'>" + sellos + "</div>" + (regalo ? "<span class='regalo'>Le toca un corte de regalo</span>" : "") + "</div>");
      if (k.celular.indexOf("sin-") !== 0) {
        var a = el("a", "wa", wa);
        a.href = U.waLink(k.celular, esPerdido(k) ? mensajeExtranar(k) : "Hola " + k.nombre.split(" ")[0] + ", te escribo de Mr. Braids.");
        a.target = "_blank"; a.rel = "noopener";
        a.setAttribute("aria-label", "Escribirle a " + k.nombre + " por WhatsApp");
        fila.appendChild(a);
      }
      cont.appendChild(fila);
    });
  }
  function fechaCorta(s) { var f = U.deIso(s); return U.DN[f.getDay()].toLowerCase() + " " + f.getDate(); }
  function mensajeExtranar(k) {
    return "¡Qué más, " + k.nombre.split(" ")[0] + "! Te habla Stiver de Mr. Braids. Hace rato no te veo por la barbería. Reserva tu corte aquí: " + location.origin + location.pathname.replace(/panel\/?$/, "");
  }
  document.getElementById("buscar").addEventListener("input", pintarClientes);
  document.getElementById("b-escribir").addEventListener("click", function () {
    var lista = st.clientes.filter(esPerdido);
    var conPermiso = lista.filter(function (k) { return k.acepta_wa; });
    var c = abrirHoja("Te extrañamos",
      "<p class='mini'>Toca cada uno: se abre WhatsApp con el mensaje listo y le das enviar. Solo salen los que aceptaron mensajes al reservar (" + conPermiso.length + " de " + lista.length + ").</p><div class='envios' id='envios'></div>" +
      "<div class='botones'><button class='btn ghost' type='button' id='e-x'>Cerrar</button></div>");
    var cont = c.querySelector("#envios");
    if (!conPermiso.length) cont.appendChild(el("p", "vacio", "Ninguno aceptó mensajes de WhatsApp."));
    conPermiso.forEach(function (k) {
      var f = el("div", "envio", "<div><b>" + esc(k.nombre) + "</b><div class='mini'>Hace " + diasDesde(k.ultima) + " días</div></div>");
      var a = el("a", "btn small verde", "Enviar");
      a.href = U.waLink(k.celular, mensajeExtranar(k));
      a.target = "_blank"; a.rel = "noopener";
      a.addEventListener("click", function () { f.classList.add("hecho"); a.textContent = "Abierto"; });
      f.appendChild(a);
      cont.appendChild(f);
    });
    c.querySelector("#e-x").addEventListener("click", cerrarHoja);
  });

  // ---------- caja ----------
  var seg = document.getElementById("seg");
  [["dia", "Hoy"], ["sem", "Semana"], ["mes", "Mes"]].forEach(function (p) {
    var b = el("button", "", p[1]);
    b.type = "button";
    b.setAttribute("aria-pressed", p[0] === st.periodo ? "true" : "false");
    b.addEventListener("click", function () { st.periodo = p[0]; Array.prototype.forEach.call(seg.children, function (x) { x.setAttribute("aria-pressed", "false"); }); b.setAttribute("aria-pressed", "true"); cargarCaja(); });
    seg.appendChild(b);
  });
  function rango() {
    if (st.periodo === "dia") return [HOY, HOY, "hoy"];
    if (st.periodo === "sem") { var lun = U.sumaDias(HOY, -((HOY.getDay() + 6) % 7)); return [lun, HOY, "esta semana"]; }
    return [new Date(HOY.getFullYear(), HOY.getMonth(), 1), HOY, "este mes"];
  }
  async function cargarCaja() {
    var R = rango(), desde = U.sumaDias(HOY, -6) < R[0] ? U.sumaDias(HOY, -6) : R[0];
    var r = await Promise.all([
      sb.from("mb_citas").select("fecha,precio,servicio_nombre").eq("estado", "atendida").gte("fecha", U.iso(desde)).lte("fecha", U.iso(HOY)),
      sb.from("mb_gastos").select("*").gte("fecha", U.iso(R[0])).lte("fecha", U.iso(R[1])).order("fecha", { ascending: false })
    ]);
    var citas = r[0].data || [], gastos = r[1].data || [];
    var enRango = citas.filter(function (c) { return c.fecha >= U.iso(R[0]) && c.fecha <= U.iso(R[1]); });
    var total = enRango.reduce(function (a, c) { return a + c.precio; }, 0);
    var g = gastos.reduce(function (a, x) { return a + x.valor; }, 0);
    document.getElementById("t-lbl").textContent = "Ganado " + R[2];
    contar(document.getElementById("t-val"), total);
    document.getElementById("t-cortes").textContent = enRango.length + (enRango.length === 1 ? " servicio" : " servicios");
    document.getElementById("t-gastos").textContent = "Gastos " + plata(g);
    document.getElementById("t-neto").textContent = "Te queda " + plata(total - g);
    // barras últimos 7 días
    var barras = document.getElementById("barras");
    barras.innerHTML = "";
    var dias = [];
    for (var i = 6; i >= 0; i--) { var f = U.sumaDias(HOY, -i); dias.push([f, citas.filter(function (c) { return c.fecha === U.iso(f); }).reduce(function (a, c) { return a + c.precio; }, 0)]); }
    var max = Math.max.apply(null, dias.map(function (d) { return d[1]; }).concat([1]));
    dias.forEach(function (d, i) {
      var b = el("div", "barra" + (i === 6 ? " hoy" : ""), "<i style='height:" + Math.max(3, d[1] / max * 100) + "%;animation-delay:" + (i * 60) + "ms'></i><span>" + U.DN[d[0].getDay()].charAt(0) + "</span>");
      b.setAttribute("aria-label", U.DL[d[0].getDay()] + ": " + plata(d[1]));
      b.title = plata(d[1]);
      barras.appendChild(b);
    });
    // lo que más vende
    var cuenta = {};
    enRango.forEach(function (c) { cuenta[c.servicio_nombre] = (cuenta[c.servicio_nombre] || 0) + 1; });
    var top = document.getElementById("top");
    top.innerHTML = "";
    var orden = Object.keys(cuenta).sort(function (a, b) { return cuenta[b] - cuenta[a]; }).slice(0, 5);
    if (!orden.length) top.appendChild(el("li", "", "<span class='mini'>Todavía no hay servicios atendidos " + R[2] + ".</span>"));
    orden.forEach(function (n) { top.appendChild(el("li", "", "<span>" + esc(n) + "</span><span><b>" + cuenta[n] + "</b> " + (cuenta[n] === 1 ? "vez" : "veces") + "</span>")); });
    // gastos
    var lg = document.getElementById("gastos");
    lg.innerHTML = "";
    if (!gastos.length) lg.appendChild(el("li", "", "<span class='mini'>Sin gastos " + R[2] + ".</span>"));
    gastos.forEach(function (x) {
      var li = el("li", "", "<span>" + esc(x.concepto) + "<br><span class='mini'>" + fechaCorta(x.fecha) + "</span></span><span class='acc'><span class='menos'>−" + plata(x.valor) + "</span></span>");
      var del = el("button", "x", "×");
      del.type = "button";
      del.setAttribute("aria-label", "Borrar gasto " + x.concepto);
      del.addEventListener("click", async function () { if (confirm("¿Borrar el gasto \"" + x.concepto + "\"?")) { await sb.from("mb_gastos").delete().eq("id", x.id); cargarCaja(); } });
      li.querySelector(".acc").appendChild(del);
      lg.appendChild(li);
    });
  }
  function contar(nodo, obj) {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) { nodo.textContent = plata(obj); return; }
    var t0 = null;
    function a(t) { if (t0 == null) t0 = t; var p = Math.min(1, (t - t0) / 700); nodo.textContent = plata(Math.round(obj * (1 - Math.pow(1 - p, 3)) / 100) * 100); if (p < 1) requestAnimationFrame(a); }
    requestAnimationFrame(a);
  }
  document.getElementById("b-gasto").addEventListener("click", function () {
    var c = abrirHoja("Agregar gasto",
      "<form id='f-gasto'><div class='campo'><label for='g-con'>¿En qué?</label><input id='g-con' required maxlength='80' placeholder='Ej: Cuchillas, talco, luz'></div>" +
      "<div class='fila2'><div class='campo'><label for='g-val'>Valor</label><input id='g-val' type='number' inputmode='numeric' min='1' step='100' required placeholder='35000'></div>" +
      "<div class='campo'><label for='g-fecha'>Día</label><input id='g-fecha' type='date' value='" + U.iso(HOY) + "'></div></div>" +
      "<div class='botones'><button class='btn ghost' type='button' id='g-x'>Cancelar</button><button class='btn rojo' type='submit'>Guardar gasto</button></div></form>");
    c.querySelector("#g-x").addEventListener("click", cerrarHoja);
    c.querySelector("#f-gasto").addEventListener("submit", async function (e) {
      e.preventDefault();
      var v = parseInt(c.querySelector("#g-val").value, 10);
      var con = c.querySelector("#g-con").value.trim();
      if (!con || !(v > 0)) return avisar(c, "Escribe en qué fue y cuánto.");
      var r = await sb.from("mb_gastos").insert({ concepto: con, valor: v, fecha: c.querySelector("#g-fecha").value });
      if (r.error) return avisar(c, r.error.message);
      cerrarHoja(); cargarCaja();
    });
  });

  // ---------- más ----------
  function ico(path) { return '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + "</svg>"; }
  var I = {
    serv: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.1 8.1L20 20M8.1 15.9L20 4"/>',
    hor: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    desc: '<path d="M17 8h1a4 4 0 0 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/>',
    prod: '<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8"/>',
    fac: '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6"/>',
    promo: '<path d="M20 12l-8 8-9-9V3h8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    foto: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
    resena: '<path d="M12 2l3 6.6 7 .7-5.3 4.8 1.6 7L12 17.5 5.7 21l1.6-7L2 9.3l7-.7z"/>',
    espera: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'
  };
  function grid(id, items) {
    var g = document.getElementById(id);
    g.innerHTML = "";
    items.forEach(function (it) {
      var b = el("button", "mod", ico(I[it[1]]) + "<span>" + it[0] + "</span>" + (it[2] ? "" : "<span class='tag'>Pronto</span>"));
      b.type = "button";
      if (it[2]) b.addEventListener("click", it[2]); else b.disabled = true;
      g.appendChild(b);
    });
  }
  grid("g-negocio", [["Servicios y precios", "serv", hojaServicios], ["Horario", "hor", hojaHorario], ["Descansos", "desc", hojaDescansos], ["Lista de espera", "espera", hojaEspera]]);
  grid("g-pronto", [["Productos", "prod"], ["Facturas", "fac"], ["Promociones", "promo"], ["Fotos de trabajos", "foto"], ["Reseñas de Google", "resena"]]);

  // ---------- lista de espera ----------
  function msgEspera(e) {
    var f = U.deIso(e.fecha);
    return "Hola " + e.nombre.split(" ")[0] + ", te escribo de Mr. Braids. Se liberó un cupo el " + U.DL[f.getDay()].toLowerCase() + " " + f.getDate() + ". ¿Te lo separo? Dime a qué hora te sirve.";
  }
  function filaEspera(e, alQuitar) {
    var f = U.deIso(e.fecha), sv = servPorId(e.servicio_id);
    var d = el("div", "card", "<div class='fila'><b>" + esc(e.nombre) + "</b><span class='estado " + (e.estado === "avisado" ? "e-hecha'>Avisado" : "e-prox'>Esperando") + "</span></div><span class='serv'>" + U.DL[f.getDay()] + " " + f.getDate() + (sv ? " · " + esc(sv.nombre) : "") + " · " + esc(e.celular) + "</span>");
    var acc = el("div", "acciones");
    var w = el("a", "btn small verde", "Escribirle"); w.href = U.waLink("57" + e.celular, msgEspera(e)); w.target = "_blank"; w.rel = "noopener";
    w.addEventListener("click", function () { sb.from("mb_espera").update({ estado: "avisado" }).eq("id", e.id).then(function () {}); });
    var q = el("button", "btn small ghost", "Quitar"); q.type = "button";
    q.addEventListener("click", async function () { q.disabled = true; var r = await sb.from("mb_espera").delete().eq("id", e.id); if (r.error) { q.disabled = false; return alert("No se pudo quitar: " + r.error.message); } d.remove(); if (alQuitar) alQuitar(); });
    acc.appendChild(w); acc.appendChild(q); d.appendChild(acc);
    return d;
  }
  function pintarEsperaDia(lista) {
    var caja = document.getElementById("citas");
    if (!lista.length) return;
    var b = el("div", "espera-dia", "<b>" + (lista.length === 1 ? "1 persona" : lista.length + " personas") + " en lista de espera este día</b><span>Si se libera una hora, escríbeles.</span>");
    lista.forEach(function (e) { b.appendChild(filaEspera(e)); });
    caja.insertBefore(b, caja.firstChild);
  }
  async function hojaEspera() {
    var c = abrirHoja("Lista de espera", "<p class='mini' style='margin-bottom:10px'>Gente que quería un día lleno. Si alguien cancela, escríbeles con un toque.</p><div id='esp' style='display:grid;gap:10px'><p class='vacio'>Cargando…</p></div><div class='botones'><button class='btn rojo' type='button' id='esp-ok'>Listo</button></div>");
    c.querySelector("#esp-ok").addEventListener("click", cerrarHoja);
    var r = await sb.from("mb_espera").select("*").gte("fecha", U.iso(HOY)).order("fecha").order("creado");
    var cont = c.querySelector("#esp");
    cont.innerHTML = "";
    var lista = r.data || [];
    function vacio() { if (!cont.children.length) cont.innerHTML = "<p class='vacio'>Nadie en lista de espera.</p>"; }
    lista.forEach(function (e) { cont.appendChild(filaEspera(e, vacio)); });
    vacio();
  }

  function pintarMas() {
    var res = st.config.reservas || {};
    var s = document.getElementById("s-abiertas");
    s.checked = res.activas !== false;
    var m = st.config.mensajes || {};
    var A = [["recordatorio", "Recordatorio de cita", "Unas horas antes de la cita"], ["te_extranamos", "\"Te extrañamos\"", "A las " + Math.round(diasExtranar() / 7) + " semanas sin venir"], ["resena", "Pedir reseña en Google", "Después de atender"], ["cumple", "Feliz cumpleaños", "Con un descuento de regalo"]];
    var cont = document.getElementById("avisos");
    cont.innerHTML = "";
    A.forEach(function (a) {
      var l = el("label", "sw", "<div><b>" + a[1] + "</b><span>" + a[2] + "</span></div><input id='m-" + a[0] + "' type='checkbox'" + (m[a[0]] ? " checked" : "") + ">");
      l.setAttribute("for", "m-" + a[0]);
      l.querySelector("input").addEventListener("change", function () { m[a[0]] = this.checked; guardarConfig("mensajes", m); });
      cont.appendChild(l);
    });
  }
  document.getElementById("s-abiertas").addEventListener("change", function () {
    var res = st.config.reservas || {};
    res.activas = this.checked;
    guardarConfig("reservas", res);
  });
  // ---------- avisos push en este celular ----------
  var VAPID = "BIxy9sv-OLBoNCGig7VxnSgqBw9T4g-jRt8lPO1a_og1qNNyOB7MdnTKNApOD8q3suCiqti_gqIiuaOidfLVULY";
  var sPush = document.getElementById("s-push"), pushTxt = document.getElementById("push-txt"), bPrueba = document.getElementById("b-push-prueba");
  function llave(b) { b = b.replace(/-/g, "+").replace(/_/g, "/"); var r = atob(b + "===".slice((b.length + 3) % 4)); return Uint8Array.from(r, function (c) { return c.charCodeAt(0); }); }
  async function regSW() { return navigator.serviceWorker.register("sw.js", { scope: "./" }); }
  async function prepararPush() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      sPush.disabled = true;
      pushTxt.textContent = /iP(hone|ad)/.test(navigator.userAgent)
        ? "En iPhone: toca Compartir → \"Agregar a inicio\", abre el panel desde ese ícono y vuelve aquí."
        : "Este navegador no permite notificaciones. Abre el panel en Chrome.";
      return;
    }
    try {
      var reg = await regSW();
      var sub = await reg.pushManager.getSubscription();
      sPush.checked = !!sub && Notification.permission === "granted";
      if (sub && sPush.checked) await guardarSub(sub); // por si la base la borró
    } catch (e) { sPush.checked = false; }
    if (Notification.permission === "denied") pushTxt.textContent = "Bloqueaste las notificaciones. Actívalas en los ajustes del navegador para este sitio.";
    bPrueba.hidden = !sPush.checked;
  }
  async function guardarSub(sub) {
    var j = sub.toJSON();
    var r = await sb.from("mb_push").upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, equipo: navigator.userAgent.slice(0, 120) });
    if (r.error) throw r.error;
  }
  sPush.addEventListener("change", async function () {
    sPush.disabled = true;
    try {
      var reg = await regSW();
      if (sPush.checked) {
        if ((await Notification.requestPermission()) !== "granted") throw new Error("Sin permiso para notificaciones.");
        await navigator.serviceWorker.ready;
        var sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: llave(VAPID) });
        await guardarSub(sub);
        pushTxt.textContent = "Listo: este celular te avisa cada reserva nueva.";
      } else {
        var s0 = await reg.pushManager.getSubscription();
        if (s0) { await sb.from("mb_push").delete().eq("endpoint", s0.endpoint); await s0.unsubscribe(); }
        pushTxt.textContent = "Avisos apagados en este celular.";
      }
    } catch (e) {
      sPush.checked = false;
      pushTxt.textContent = "No se pudo activar: " + (e.message || e);
    }
    sPush.disabled = false;
    bPrueba.hidden = !sPush.checked;
  });
  bPrueba.addEventListener("click", async function () {
    bPrueba.disabled = true; bPrueba.textContent = "Enviando…";
    var r = await sb.rpc("mb_aviso_prueba");
    bPrueba.textContent = r.error ? "No se pudo: " + r.error.message : (r.data ? "Enviado, debe llegar en segundos" : "No hay celulares activados");
    setTimeout(function () { bPrueba.disabled = false; bPrueba.textContent = "Mandar aviso de prueba"; }, 4000);
  });

  async function guardarConfig(clave, valor) {
    st.config[clave] = valor;
    var r = await sb.from("mb_config").upsert({ clave: clave, valor: valor });
    if (r.error) alert("No se pudo guardar: " + r.error.message);
  }

  function hojaServicios() {
    var c = abrirHoja("Servicios y precios", "<div id='eds' style='display:grid;gap:10px'></div><div class='botones'><button class='btn ghost' type='button' id='s-add'>Agregar servicio</button><button class='btn rojo' type='button' id='s-ok'>Listo</button></div>");
    var eds = c.querySelector("#eds");
    function fila(s) {
      var d = el("div", "ed",
        "<input type='text' aria-label='Nombre del servicio' value='" + esc(s.nombre) + "' data-k='nombre' maxlength='50'>" +
        "<div class='fila2'><label class='mini'>Precio<input type='number' inputmode='numeric' step='500' min='0' value='" + s.precio + "' data-k='precio'></label>" +
        "<label class='mini'>Minutos<input type='number' inputmode='numeric' step='5' min='5' max='240' value='" + s.duracion_min + "' data-k='duracion_min'></label></div>" +
        "<label class='chk'><input type='checkbox' data-k='activo'" + (s.activo ? " checked" : "") + "> Se muestra en la página</label>");
      d.querySelectorAll("[data-k]").forEach(function (inp) {
        inp.addEventListener("change", async function () {
          var k = inp.getAttribute("data-k"), v = inp.type === "checkbox" ? inp.checked : inp.type === "number" ? parseInt(inp.value, 10) : inp.value.trim();
          if (inp.type === "number" && !(v >= 0)) return;
          var cambio = {}; cambio[k] = v;
          var r = await sb.from("mb_servicios").update(cambio).eq("id", s.id);
          if (r.error) { avisar(c, r.error.message); return; }
          s[k] = v;
          avisar(c, "Guardado.", true);
        });
      });
      eds.appendChild(d);
    }
    st.serv.forEach(fila);
    c.querySelector("#s-add").addEventListener("click", async function () {
      var r = await sb.from("mb_servicios").insert({ nombre: "Nuevo servicio", precio: 10000, duracion_min: 20, orden: st.serv.length + 1, activo: false }).select().single();
      if (r.error) return avisar(c, r.error.message);
      st.serv.push(r.data); fila(r.data);
    });
    c.querySelector("#s-ok").addEventListener("click", cerrarHoja);
  }

  function hojaHorario() {
    var c = abrirHoja("Horario", "<p class='mini'>Apaga el día que no abres. Los cambios se guardan solos.</p><div id='eds' style='display:grid;gap:10px;margin-top:10px'></div><div class='botones'><button class='btn rojo' type='button' id='h-ok'>Listo</button></div>");
    var eds = c.querySelector("#eds");
    [1, 2, 3, 4, 5, 6, 0].forEach(function (d) {
      var h = st.horario.filter(function (x) { return x.dia === d; })[0] || { dia: d, abre: null, cierra: null, activo: false };
      var div = el("div", "ed",
        "<label class='chk'><input type='checkbox' data-k='activo'" + (h.activo ? " checked" : "") + "> " + U.DL[d] + "</label>" +
        "<div class='fila2'><label class='mini'>Abre<input type='time' data-k='abre' value='" + (h.abre || "09:00").slice(0, 5) + "'></label>" +
        "<label class='mini'>Cierra<input type='time' data-k='cierra' value='" + (h.cierra || "19:00").slice(0, 5) + "'></label></div>");
      div.querySelectorAll("[data-k]").forEach(function (inp) {
        inp.addEventListener("change", async function () {
          var fila = { dia: d, activo: div.querySelector("[data-k=activo]").checked, abre: div.querySelector("[data-k=abre]").value, cierra: div.querySelector("[data-k=cierra]").value };
          if (U.aMin(fila.cierra) <= U.aMin(fila.abre)) return avisar(c, "En " + U.DL[d] + " la hora de cerrar debe ser después de la de abrir.");
          var r = await sb.from("mb_horario").upsert(fila);
          if (r.error) return avisar(c, r.error.message);
          await cargarBase(); pintarDias(); cargarAgenda();
          avisar(c, U.DL[d] + " guardado.", true);
        });
      });
      eds.appendChild(div);
    });
    c.querySelector("#h-ok").addEventListener("click", cerrarHoja);
  }

  function hojaDescansos() {
    var c = abrirHoja("Descansos", "<p class='mini'>Ratos fijos de cada semana en que no se atiende, como el almuerzo.</p><ul class='lista' id='ld' style='margin-top:10px'></ul>" +
      "<form id='f-desc' class='ed' style='margin-top:12px'><select id='d-dia' aria-label='Día'>" + [1, 2, 3, 4, 5, 6, 0].map(function (d) { return "<option value='" + d + "'>" + U.DL[d] + "</option>"; }).join("") + "</select>" +
      "<div class='fila2'><label class='mini'>Desde<input type='time' id='d-ini' value='13:00'></label><label class='mini'>Hasta<input type='time' id='d-fin' value='14:00'></label></div>" +
      "<button class='btn' type='submit'>Agregar descanso</button></form><div class='botones'><button class='btn rojo' type='button' id='d-ok'>Listo</button></div>");
    function pintar() {
      var ld = c.querySelector("#ld");
      ld.innerHTML = "";
      if (!st.descansos.length) ld.appendChild(el("li", "", "<span class='mini'>Sin descansos.</span>"));
      st.descansos.forEach(function (d) {
        var li = el("li", "", "<span><b>" + U.DL[d.dia] + "</b> " + U.hhmm(U.aMin(d.inicio)) + " – " + U.hhmm(U.aMin(d.fin)) + "</span><span class='acc'></span>");
        var x = el("button", "x", "×"); x.type = "button"; x.setAttribute("aria-label", "Quitar descanso");
        x.addEventListener("click", async function () { await sb.from("mb_descansos").delete().eq("id", d.id); await cargarBase(); pintar(); cargarAgenda(); });
        li.querySelector(".acc").appendChild(x);
        ld.appendChild(li);
      });
    }
    pintar();
    c.querySelector("#f-desc").addEventListener("submit", async function (e) {
      e.preventDefault();
      var ini = c.querySelector("#d-ini").value, fin = c.querySelector("#d-fin").value;
      if (U.aMin(fin) <= U.aMin(ini)) return avisar(c, "La hora final debe ser después de la inicial.");
      var r = await sb.from("mb_descansos").insert({ dia: +c.querySelector("#d-dia").value, inicio: ini, fin: fin });
      if (r.error) return avisar(c, r.error.message);
      await cargarBase(); pintar(); cargarAgenda();
    });
    c.querySelector("#d-ok").addEventListener("click", cerrarHoja);
  }

  // ---------- navegación ----------
  var VISTAS = ["entrar", "agenda", "clientes", "caja", "mas"];
  function ver(v) {
    VISTAS.forEach(function (n) {
      var c = document.getElementById("v-" + n), antes = c.hidden;
      c.hidden = n !== v;
      if (!c.hidden && antes) { c.style.animation = "none"; void c.offsetWidth; c.style.animation = ""; }
    });
    document.getElementById("nav").hidden = v === "entrar";
    document.querySelectorAll(".nav [data-v]").forEach(function (a) { if (a.getAttribute("data-v") === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    window.scrollTo(0, 0);
  }
  function mostrar() {
    if (!st.listo) return;
    var v = (location.hash || "").replace("#", "");
    if (VISTAS.indexOf(v) < 1) v = "agenda";
    ver(v);
    if (v === "agenda") { pintarDias(); cargarAgenda(); }
    if (v === "clientes") cargarClientes();
    if (v === "caja") cargarCaja();
    if (v === "mas") pintarMas();
  }
  window.addEventListener("hashchange", mostrar);
  document.addEventListener("visibilitychange", function () { if (!document.hidden && st.listo && location.hash === "#agenda") cargarAgenda(); });
  setInterval(function () { if (!document.hidden && st.listo && location.hash === "#agenda") cargarAgenda(); }, 60000);
  sb.auth.onAuthStateChange(function (ev) { if (ev === "SIGNED_IN" && !st.listo) arrancar(); });
  arrancar();
})();
