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

  // Standbild-Ebenen einmal zeichnen, pro Bild nur noch zusammensetzen
  function scene(D, cover, o) {
    var layer = function () { var c = document.createElement("canvas"); c.width = W; c.height = H; return c; };
    var bg = layer(), text = layer(), art = o.photo || cover, p = D.palette(o.bg, art, o.accent);
    var bx = bg.getContext("2d");
    bx.fillStyle = p.bg; bx.fillRect(0, 0, W, H);
    if (o.bg === "blur") D.blurred(bx, art, W, H);
    var tb = D.textBlock(text.getContext("2d"), o, p, W - 140);
    var size = Math.min(W - 260, H - TOP - BOTTOM - tb.height - 150);
    var top = TOP + 20 + Math.max(0, (H - TOP - BOTTOM - 20 - size - 130 - tb.height) / 2);
    tb.draw(W / 2, top + size + 130);
    return { bg: bg, text: text, art: art, p: p, size: size, top: top };
  }

  // t: Sekunden seit Start, total: Länge, levels: BARS Werte zwischen 0 und 1
  function frame(D, x, s, t, total, levels) {
    x.drawImage(s.bg, 0, 0);
    var bass = (levels[0] + levels[1] + levels[2] + levels[3]) / 4;
    // Langsames Heranzoomen plus leichter Puls im Takt
    var k = 1 + 0.04 * (t / total) + 0.035 * bass, size = s.size * k;
    D.place(x, s.art, (W - size) / 2, s.top + (s.size - size) / 2, size, size);
    var y = s.top + s.size + 108, step = s.size / BARS;
    x.fillStyle = s.p.btn;
    // Ohne Ton keine Pegelbalken: sie würden nicht zum später gewählten Song passen
    for (var i = 0; !s.silent && i < BARS; i++) {
      var h = 6 + 78 * levels[i];
      x.fillRect((W - s.size) / 2 + i * step + step * 0.2, y - h, step * 0.6, h);
    }
    x.globalAlpha = Math.min(1, 0.25 + t / 0.8);
    x.drawImage(s.text, 0, 0);
    x.globalAlpha = 1;
    x.fillStyle = s.p.ink; x.fillRect(0, H - 8, W * Math.min(1, t / total), 8);
  }

  // Ohne Ton: gleiche Bewegung, Zeit aus der Uhr des Browsers
  function playSilent(D, canvas, cover, o, opts) {
    canvas.width = W; canvas.height = H;
    var x = canvas.getContext("2d"), s = scene(D, cover, o), total = opts.seconds;
    s.silent = true;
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
    var s = scene(D, cover, o);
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
    var s = scene(D, cover, o);
    s.silent = silent;
    frame(D, canvas.getContext("2d"), s, 2, 15, levels);
  }

  window.rlsdVideo = { type: videoType, play: play, still: still };
})();
