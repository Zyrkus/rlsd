// Kurzvideo 9:16 für die Werbung: bewegtes Cover, Pegelbalken und ein Ausschnitt aus dem selbst hochgeladenen Song.
// Alles entsteht im Browser (Canvas + MediaRecorder), der Song wird nirgends hochgeladen – nur das fertige Video, wenn man es bewirbt.
(function () {
  "use strict";
  // TOP/BOTTOM: Metas Schutzzonen für Reels (oben 14 %, unten 35 %)
  var W = 1080, H = 1920, TOP = 270, BOTTOM = 672, BARS = 28;
  var TYPES = ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"];

  var SILENT_TYPES = ["video/mp4;codecs=avc1.640028", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
  function videoType(silent) {
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return null;
    return (silent ? SILENT_TYPES : TYPES).filter(function (t) { return MediaRecorder.isTypeSupported(t); })[0] || null;
  }

  // Vier Stile. "cover" ist der Standard.
  var STYLES = [["cover", "Cover"], ["vinyl", "Vinyl"], ["full", "Vollbild"], ["player", "Player"]];
  function layer(w, h) { var c = document.createElement("canvas"); c.width = w || W; c.height = h || H; return c; }

  // Schallplatte: stehende Rillen plus rundes Cover, das sich dreht
  function record(D, art, size) {
    var disc = layer(size, size), x = disc.getContext("2d"), r = size / 2;
    x.fillStyle = "#0a0a0a"; x.beginPath(); x.arc(r, r, r - 2, 0, 7); x.fill();
    x.lineWidth = 2;
    for (var k = 0.66; k <= 0.99; k += 0.055) {
      x.strokeStyle = k > 0.97 ? "rgba(255,255,255,.28)" : "rgba(255,255,255,.09)";
      x.beginPath(); x.arc(r, r, r * k - 2, 0, 7); x.stroke();
    }
    var d = Math.round(size * 0.62), label = layer(d, d), lx = label.getContext("2d");
    lx.beginPath(); lx.arc(d / 2, d / 2, d / 2, 0, 7); lx.clip();
    D.place(lx, art, 0, 0, d, d);
    return { disc: disc, label: label };
  }

  // Etwas kleinere Schrift, damit Platte und Player-Cover innerhalb der Schutzzonen größer werden
  function smaller(D, x, o, p, max, f) {
    var t = D.textBlock(x, o, p, max / f);
    return { height: t.height * f, draw: function (ax, y) { x.save(); x.scale(f, f); t.draw(ax / f, y / f); x.restore(); } };
  }

  // Standbild-Ebenen einmal zeichnen, pro Bild nur noch zusammensetzen
  function scene(D, cover, o, silent) {
    var bg = layer(), text = layer(), art = o.photo || cover, p = D.palette(o.bg, art, o.accent);
    var style = STYLES.some(function (v) { return v[0] === o.video; }) ? o.video : "cover";
    var bx = bg.getContext("2d"), tx = text.getContext("2d"), room = H - TOP - BOTTOM;
    bx.fillStyle = p.bg; bx.fillRect(0, 0, W, H);
    if (o.bg === "blur") D.blurred(bx, art, W, H);
    var s = { bg: bg, text: text, art: art, p: p, style: style, silent: silent };
    if (style === "full") {
      // Bild füllt alles, Text steht auf einer Fläche, die an der unteren Schutzzone endet
      var tf = D.textBlock(tx, o, p, W - 260), bars = silent ? 0 : 110;
      s.box = { x: 70, y: H - BOTTOM - (tf.height + bars + 96), w: W - 140, h: tf.height + bars + 96 };
      tf.draw(W / 2, s.box.y + 48 + bars);
    } else if (style === "player") {
      // Weiße (bei hellem Hintergrund ebenfalls weiße) Karte wie ein Musikplayer
      var cp = { bg: "#ffffff", ink: "#14161c", sub: "#5b6070", btn: o.accent && o.accent.toUpperCase() !== "#FFFFFF" ? o.accent : "#14161c" };
      cp.btnInk = o.accent && o.accent.toUpperCase() !== "#FFFFFF" ? p.btnInk : "#ffffff";
      var tp = smaller(D, tx, o, cp, W - 300, 0.76);
      var side = Math.max(200, Math.min(W - 300, room - tp.height - 202)), high = side + tp.height + 202;
      var cy = TOP + Math.max(0, (room - high) / 2);
      bx.fillStyle = cp.bg; bx.beginPath(); bx.roundRect(90, cy, W - 180, high, 40); bx.fill();
      tp.draw(W / 2, cy + 48 + side + 36);
      s.p = cp; s.size = side; s.top = cy + 48; s.line = cy + high - 58;
    } else {
      var tb = style === "vinyl" ? smaller(D, tx, o, p, W - 140, 0.76) : D.textBlock(tx, o, p, W - 140);
      s.size = Math.min(W - 260, room - tb.height - 150);
      s.top = TOP + 20 + Math.max(0, (room - 20 - s.size - 130 - tb.height) / 2);
      tb.draw(W / 2, s.top + s.size + 130);
      if (style === "vinyl") s.vinyl = record(D, art, Math.round(s.size));
    }
    return s;
  }

  // Ohne Ton keine Pegelbalken: sie würden nicht zum später gewählten Song passen
  function equalizer(x, s, levels, left, width, y) {
    var step = width / BARS;
    x.fillStyle = s.p.btn;
    for (var i = 0; !s.silent && i < BARS; i++) {
      var h = 6 + 78 * levels[i];
      x.fillRect(left + i * step + step * 0.2, y - h, step * 0.6, h);
    }
  }

  // t: Sekunden seit Start, total: Länge, levels: BARS Werte zwischen 0 und 1
  function frame(D, x, s, t, total, levels) {
    x.drawImage(s.bg, 0, 0);
    var bass = (levels[0] + levels[1] + levels[2] + levels[3]) / 4;
    // Langsames Heranzoomen plus leichter Puls im Takt
    var k = 1 + 0.04 * (t / total) + 0.035 * bass, fade = Math.min(1, 0.25 + t / 0.8);
    if (s.style === "full") {
      var z = k + 0.04 * (t / total);
      D.place(x, s.art, -(z - 1) * W / 2, -(z - 1) * H / 2, W * z, H * z);
      x.fillStyle = s.p.bg; x.beginPath(); x.roundRect(s.box.x, s.box.y, s.box.w, s.box.h, 36); x.fill();
      equalizer(x, s, levels, s.box.x + 60, s.box.w - 120, s.box.y + 126);
    } else if (s.style === "player") {
      var left = (W - s.size) / 2, q = (k - 1) * s.size / 2;
      x.save(); x.beginPath(); x.roundRect(left, s.top, s.size, s.size, 20); x.clip();
      D.place(x, s.art, left - q, s.top - q, s.size + 2 * q, s.size + 2 * q);
      x.restore();
      var w = W - 300, done = w * Math.min(1, t / total);
      x.fillStyle = "#e3e5ec"; x.fillRect(150, s.line - 5, w, 10);
      x.fillStyle = s.p.btn; x.fillRect(150, s.line - 5, done, 10);
      x.beginPath(); x.arc(150 + done, s.line, 16 + 20 * bass, 0, 7); x.fill();
    } else {
      var size = s.size * (s.vinyl ? 1 + 0.035 * bass : k), px = (W - size) / 2, py = s.top + (s.size - size) / 2;
      if (s.vinyl) {
        x.drawImage(s.vinyl.disc, px, py, size, size);
        var d = size * 0.62;
        x.save(); x.translate(W / 2, py + size / 2); x.rotate(t * Math.PI / 3);
        x.drawImage(s.vinyl.label, -d / 2, -d / 2, d, d);
        x.restore();
        x.fillStyle = s.p.bg; x.beginPath(); x.arc(W / 2, py + size / 2, size * 0.022, 0, 7); x.fill();
      } else D.place(x, s.art, px, py, size, size);
      equalizer(x, s, levels, (W - s.size) / 2, s.size, s.top + s.size + 108);
    }
    x.globalAlpha = fade;
    x.drawImage(s.text, 0, 0);
    x.globalAlpha = 1;
    if (s.style !== "player") { x.fillStyle = s.p.ink; x.fillRect(0, H - 8, W * Math.min(1, t / total), 8); }
  }

  // Ohne Ton: gleiche Bewegung, Zeit aus der Uhr des Browsers
  function playSilent(D, canvas, cover, o, opts) {
    canvas.width = W; canvas.height = H;
    var x = canvas.getContext("2d"), s = scene(D, cover, o, true), total = opts.seconds;
    var levels = [];
    for (var i = 0; i < BARS; i++) levels.push(0);
    var recorder = null, stream = null, chunks = [], stopped = false, aborted = false, finish, t0;
    var done = new Promise(function (resolve) { finish = resolve; });
    var type = videoType(true);
    if (opts.record) {
      stream = canvas.captureStream(30);
      recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6000000 });
      recorder.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
    }
    function end() {
      if (stopped) return;
      stopped = true;
      document.removeEventListener("visibilitychange", hidden);
      if (!recorder) return finish(null);
      recorder.onstop = function () {
        stream.getTracks().forEach(function (t) { t.stop(); });
        finish(aborted ? null : new Blob(chunks, { type: type.split(";")[0] }));
      };
      recorder.stop();
    }
    function hidden() { if (document.hidden && recorder) { aborted = true; end(); } }
    function tick(now) {
      if (stopped) return;
      if (!canvas.isConnected) { aborted = true; return end(); }
      var t = Math.max(0, (now - t0) / 1000);
      // leichtes Pulsieren wie bei einem ruhigen Takt
      levels[0] = levels[1] = levels[2] = levels[3] = 0.25 * Math.pow(Math.max(0, Math.cos(t * Math.PI * 2)), 8);
      frame(D, x, s, Math.min(t, total), total, levels);
      if (opts.progress) opts.progress(Math.min(1, t / total));
      if (t >= total) return end();
      requestAnimationFrame(tick);
    }
    document.addEventListener("visibilitychange", hidden);
    frame(D, x, s, 0, total, levels);
    if (recorder) recorder.start(1000);
    t0 = performance.now();
    requestAnimationFrame(tick);
    return { done: done, stop: function () { aborted = true; end(); } };
  }

  // Spielt den Ausschnitt ab und zeichnet dazu; mit record=true wird mitgeschnitten.
  // opts: context (AudioContext), start, seconds, record, progress. Gibt { done: Promise<Blob oder null>, stop() } zurück.
  function play(D, canvas, cover, o, audio, opts) {
    if (!audio) return playSilent(D, canvas, cover, o, opts);
    var ac = opts.context, x = canvas.getContext("2d");
    canvas.width = W; canvas.height = H;
    var s = scene(D, cover, o, false);
    var total = Math.min(opts.seconds, audio.duration - opts.start);
    var src = ac.createBufferSource(), gain = ac.createGain(), an = ac.createAnalyser();
    src.buffer = audio; an.fftSize = 256; an.smoothingTimeConstant = 0.7;
    src.connect(gain); gain.connect(an); an.connect(ac.destination);
    var recorder = null, chunks = [], stream = null;
    if (opts.record) {
      var dest = ac.createMediaStreamDestination(); an.connect(dest);
      stream = canvas.captureStream(30);
      stream.addTrack(dest.stream.getAudioTracks()[0]);
      recorder = new MediaRecorder(stream, { mimeType: videoType(), videoBitsPerSecond: 6000000, audioBitsPerSecond: 160000 });
      recorder.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
    }
    var data = new Uint8Array(an.frequencyBinCount), levels = new Array(BARS), stopped = false, aborted = false, finish;
    var done = new Promise(function (resolve) { finish = resolve; });
    var t0 = ac.currentTime + 0.05;
    gain.gain.setValueAtTime(1, t0 + Math.max(0, total - 0.6));
    gain.gain.linearRampToValueAtTime(0.0001, t0 + total);
    function end() {
      if (stopped) return;
      stopped = true;
      document.removeEventListener("visibilitychange", hidden);
      try { src.stop(); } catch (e) { /* schon beendet */ }
      src.disconnect(); an.disconnect();
      if (!recorder) return finish(null);
      recorder.onstop = function () {
        stream.getTracks().forEach(function (t) { t.stop(); });
        finish(aborted ? null : new Blob(chunks, { type: videoType().split(";")[0] }));
      };
      recorder.stop();
    }
    // Im Hintergrund-Tab zeichnet der Browser nicht weiter, die Aufnahme wäre unbrauchbar
    function hidden() { if (document.hidden && recorder) { aborted = true; end(); } }
    function tick() {
      if (stopped) return;
      if (!canvas.isConnected) { aborted = true; return end(); }
      var t = Math.max(0, ac.currentTime - t0);
      an.getByteFrequencyData(data);
      for (var i = 0; i < BARS; i++) levels[i] = data[1 + i * 2] / 255;
      frame(D, x, s, Math.min(t, total), total, levels);
      if (opts.progress) opts.progress(Math.min(1, t / total));
      if (t >= total) return end();
      requestAnimationFrame(tick);
    }
    document.addEventListener("visibilitychange", hidden);
    frame(D, x, s, 0, total, levels.fill(0));
    if (recorder) recorder.start(1000);
    src.start(t0, opts.start, total);
    tick();
    return { done: done, stop: function () { aborted = true; end(); } };
  }

  // Ruhiges Vorschaubild ohne Ton (auch Titelbild der Anzeige)
  function still(D, canvas, cover, o, silent) {
    canvas.width = W; canvas.height = H;
    var levels = [];
    for (var i = 0; i < BARS; i++) levels.push(0.25 + 0.5 * Math.abs(Math.sin(i * 1.7)));
    levels[0] = levels[1] = levels[2] = levels[3] = 0;
    var s = scene(D, cover, o, silent);
    frame(D, canvas.getContext("2d"), s, 2, 15, levels);
  }

  window.rlsdVideo = { type: videoType, play: play, still: still, styles: STYLES };
})();
