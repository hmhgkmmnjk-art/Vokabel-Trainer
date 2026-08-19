/* =========================================================================
   Kroatisch Vokabeltrainer – Logik
   Keine externen Abhängigkeiten außer SheetJS (vendor/xlsx.full.min.js).
   Daten liegen lokal im Browser (localStorage).
   ========================================================================= */
(function () {
  "use strict";

  const STORAGE_KEY = "kroatisch-vokabeln-v1";
  const HR_CHARS = ["č", "ć", "ž", "š", "đ"];
  const MAX_BOX = 5; // Leitner-Stufen 1..5

  /** @typedef {{id:string, de:string, hr:string, cat:string, box:number, correct:number, wrong:number, lastSeen:number}} Vocab */

  /** @type {Vocab[]} */
  let vocab = [];

  // ---------- Persistenz ----------
  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      vocab = raw ? JSON.parse(raw) : [];
    } catch (e) {
      vocab = [];
    }
  }
  function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(vocab));
  }
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function makeVocab(de, hr, cat) {
    return {
      id: uid(),
      de: (de || "").trim(),
      hr: (hr || "").trim(),
      cat: (cat || "").trim(),
      box: 1,
      correct: 0,
      wrong: 0,
      lastSeen: 0,
      lastWrong: false, // zuletzt falsch beantwortet?
    };
  }

  // ---------- Hilfsfunktionen ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.add("hidden"), 2600);
  }

  function categories() {
    const set = new Set();
    vocab.forEach((v) => v.cat && set.add(v.cat));
    return Array.from(set).sort((a, b) => a.localeCompare(b, "de"));
  }

  // Antwort normalisieren: klein, getrimmt, Mehrfach-Leerzeichen weg.
  function norm(s) {
    return (s || "")
      .toLowerCase()
      .trim()
      .replace(/\s+/g, " ")
      .replace(/[.!?]+$/, "");
  }
  // Akzente/Sonderzeichen entfernen für "nachsichtigen" Vergleich.
  function stripAccents(s) {
    return s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/đ/g, "d");
  }
  // Deutsche Artikel optional machen.
  function stripArticle(s) {
    return s.replace(/^(der|die|das|ein|eine|einen|to|se)\s+/i, "").trim();
  }

  // Mögliche Lösungen aus einem Feld (getrennt durch / , ; oder Klammern).
  function acceptedAnswers(field) {
    const base = field.replace(/\(([^)]*)\)/g, ",$1,"); // Klammerinhalt als Alternative
    return base
      .split(/[\/,;]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function isCorrect(input, solutionField) {
    const given = norm(input);
    if (!given) return false;
    const variants = acceptedAnswers(solutionField);
    for (const v of variants) {
      const target = norm(v);
      if (given === target) return true;
      if (stripArticle(given) === stripArticle(target)) return true;
      if (stripAccents(given) === stripAccents(target)) return true;
      if (stripAccents(stripArticle(given)) === stripAccents(stripArticle(target))) return true;
    }
    return false;
  }

  // ---------- Navigation ----------
  function showView(name) {
    $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.view === name));
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + name));
    if (name === "list") renderList();
    if (name === "stats") renderStats();
    if (name === "learn") refreshLearnStart();
  }

  $("#tabs").addEventListener("click", (e) => {
    const btn = e.target.closest(".tab");
    if (btn) showView(btn.dataset.view);
  });

  // Segmented-Controls generisch
  function initSegmented(id) {
    const el = $("#" + id);
    el.addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      $$("button", el).forEach((b) => b.classList.toggle("active", b === btn));
      if (id === "direction" || id === "mode" || id === "smart-order") refreshLearnStart();
    });
  }
  function segValue(id) {
    return $("#" + id + " button.active").dataset.value;
  }
  ["direction", "mode", "import-mode"].forEach(initSegmented);

  /* =========================================================================
     LERNEN
     ========================================================================= */
  let quiz = null; // { items:[{vocab,dir}], index, correct, wrong, mode }

  function refreshLearnStart() {
    // Kategorie-Dropdown befüllen
    const sel = $("#category-filter");
    const current = sel.value;
    sel.innerHTML = '<option value="">Alle Kategorien</option>' +
      categories().map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    if (categories().includes(current)) sel.value = current;

    const pool = filteredPool();
    const info = $("#learn-count-info");
    if (vocab.length === 0) {
      info.textContent = "Noch keine Vokabeln vorhanden. Importiere zuerst welche im Reiter »Import«.";
      $("#btn-start-quiz").disabled = true;
    } else if (pool.length === 0 && $("#only-wrong").checked) {
      info.textContent = "Keine falsch beantworteten Vokabeln – super! Deaktiviere den Filter, um alle zu üben.";
      $("#btn-start-quiz").disabled = true;
    } else {
      info.textContent = `${pool.length} Vokabel${pool.length === 1 ? "" : "n"} in Auswahl.`;
      $("#btn-start-quiz").disabled = pool.length === 0;
    }
  }

  function filteredPool() {
    const cat = $("#category-filter").value;
    const onlyWrong = $("#only-wrong").checked;
    return vocab.filter((v) =>
      v.de && v.hr &&
      (!cat || v.cat === cat) &&
      (!onlyWrong || v.lastWrong)
    );
  }

  function buildQuizItems(sourcePool) {
    const pool = (sourcePool || filteredPool()).slice();
    const direction = segValue("direction");
    const smart = $("#smart-order").checked;

    // Reihenfolge festlegen
    if (smart) {
      // Karteikasten: niedrige Box zuerst, dazu Zufall.
      pool.sort((a, b) => {
        const wa = weight(a), wb = weight(b);
        return wb - wa;
      });
    } else {
      shuffle(pool);
    }

    return pool.map((v) => {
      let dir = direction;
      if (dir === "both") dir = Math.random() < 0.5 ? "de-hr" : "hr-de";
      return { vocab: v, dir };
    });
  }

  // Gewicht für "smart order": schwierige/neue Vokabeln höher.
  function weight(v) {
    const boxScore = (MAX_BOX + 1 - v.box) * 2;   // niedrige Box → hoch
    const errScore = v.wrong - v.correct;
    const rnd = Math.random() * 3;
    return boxScore + errScore + rnd;
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function startQuiz(sourcePool) {
    const items = buildQuizItems(sourcePool);
    if (items.length === 0) {
      toast("Keine Vokabeln in dieser Auswahl.");
      return;
    }
    quiz = { items, index: 0, correct: 0, wrong: 0, wrongVocab: [], modeSetting: segValue("mode") };
    $("#learn-start").classList.add("hidden");
    $("#learn-done").classList.add("hidden");
    $("#learn-quiz").classList.remove("hidden");
    renderQuestion();
  }

  function currentMode() {
    const s = quiz.modeSetting;
    if (s === "mix") return Math.random() < 0.5 ? "type" : "reveal";
    return s;
  }

  function renderQuestion() {
    const it = quiz.items[quiz.index];
    const v = it.vocab;
    const isDE = it.dir === "de-hr";
    const prompt = isDE ? v.de : v.hr;

    // Fortschritt
    const total = quiz.items.length;
    $("#quiz-position").textContent = `${quiz.index + 1} / ${total}`;
    $("#quiz-progress-bar").style.width = (quiz.index / total) * 100 + "%";
    $("#quiz-direction-badge").textContent = isDE ? "DE → HR" : "HR → DE";
    $("#quiz-category").textContent = v.cat || "";
    $("#quiz-prompt-label").textContent = isDE ? "Deutsch" : "Kroatisch";
    $("#quiz-prompt").textContent = prompt;

    // Modus wählen
    it._mode = currentMode();
    $("#quiz-result").classList.add("hidden");

    const typeBlock = $("#quiz-type-block");
    const revealBlock = $("#quiz-reveal-block");
    if (it._mode === "type") {
      typeBlock.classList.remove("hidden");
      revealBlock.classList.add("hidden");
      const input = $("#quiz-answer-input");
      input.value = "";
      // Kroatische Sonderzeichen nur anzeigen, wenn Antwort kroatisch ist.
      renderHrKeys(isDE);
      setTimeout(() => input.focus(), 50);
    } else {
      typeBlock.classList.add("hidden");
      revealBlock.classList.remove("hidden");
    }
  }

  function renderHrKeys(showKeys) {
    const box = $("#hr-keys");
    if (!showKeys) { box.innerHTML = ""; return; }
    box.innerHTML = HR_CHARS.map((c) => `<button type="button" data-char="${c}">${c}</button>`).join("");
  }

  $("#hr-keys").addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const input = $("#quiz-answer-input");
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    input.value = input.value.slice(0, start) + btn.dataset.char + input.value.slice(end);
    input.focus();
    const pos = start + 1;
    input.setSelectionRange(pos, pos);
  });

  function solutionText(it) {
    const v = it.vocab;
    return it.dir === "de-hr" ? v.hr : v.de;
  }

  function showResult(correct, it) {
    const v = it.vocab;
    const solution = solutionText(it);
    $("#result-status").textContent = correct ? "✓ Richtig" : "✗ Leider falsch";
    $("#result-status").className = "result-line " + (correct ? "ok" : "no");

    const other = it.dir === "de-hr" ? v.de : v.hr;
    $("#result-solution").innerHTML =
      `${escapeHtml(solution)}<span class="alt">(${escapeHtml(other)})</span>`;

    // Bei Eintippen ist Bewertung automatisch → Selbstbewertung ausblenden.
    // Bei Aufdecken bewertet der Nutzer selbst.
    const grade = $("#self-grade");
    const next = $("#btn-next");
    if (it._mode === "reveal") {
      grade.classList.remove("hidden");
      next.classList.add("hidden");
    } else {
      grade.classList.add("hidden");
      next.classList.remove("hidden");
      applyGrade(it, correct); // sofort werten
    }
    $("#quiz-result").classList.remove("hidden");
  }

  function applyGrade(it, correct) {
    const v = it.vocab;
    v.lastSeen = Date.now();
    if (correct) {
      v.correct++;
      v.box = Math.min(MAX_BOX, v.box + 1);
      v.lastWrong = false;
      quiz.correct++;
    } else {
      v.wrong++;
      v.box = 1;
      v.lastWrong = true;
      quiz.wrong++;
      if (!quiz.wrongVocab.includes(v)) quiz.wrongVocab.push(v);
    }
    save();
  }

  function checkTypedAnswer() {
    const it = quiz.items[quiz.index];
    const input = $("#quiz-answer-input").value;
    if (!input.trim()) { toast("Bitte etwas eingeben."); return; }
    const correct = isCorrect(input, solutionText(it));
    showResult(correct, it);
  }

  function revealAnswer() {
    const it = quiz.items[quiz.index];
    showResult(true, it); // Status wird bei reveal überschrieben
    $("#result-status").textContent = "Lösung";
    $("#result-status").className = "result-line";
  }

  function nextQuestion() {
    quiz.index++;
    if (quiz.index >= quiz.items.length) {
      finishQuiz();
    } else {
      renderQuestion();
    }
  }

  function finishQuiz() {
    $("#learn-quiz").classList.add("hidden");
    $("#learn-done").classList.remove("hidden");
    const total = quiz.correct + quiz.wrong;
    const pct = total ? Math.round((quiz.correct / total) * 100) : 0;
    $("#done-summary").innerHTML =
      `Du hast <strong>${quiz.items.length}</strong> Vokabeln geübt.<br>` +
      (total > 0
        ? `Richtig: <strong>${quiz.correct}</strong> · Falsch: <strong>${quiz.wrong}</strong> (${pct}%)`
        : `Alle aufgedeckt – gut gemacht!`);

    // "Falsche wiederholen"-Button nur zeigen, wenn es welche gab.
    const repeatBtn = $("#btn-repeat-wrong");
    const wrongOnes = quiz.wrongVocab.slice();
    if (wrongOnes.length) {
      repeatBtn.textContent = `Falsche wiederholen (${wrongOnes.length})`;
      repeatBtn.classList.remove("hidden");
      repeatBtn.onclick = () => startQuiz(wrongOnes);
    } else {
      repeatBtn.classList.add("hidden");
      repeatBtn.onclick = null;
    }

    quiz = null;
    refreshLearnStart();
  }

  function quitQuiz() {
    quiz = null;
    $("#learn-quiz").classList.add("hidden");
    $("#learn-start").classList.remove("hidden");
    refreshLearnStart();
  }

  // Event-Bindings Lernen
  $("#btn-start-quiz").addEventListener("click", () => startQuiz());
  $("#btn-restart").addEventListener("click", () => {
    $("#learn-done").classList.add("hidden");
    $("#learn-start").classList.remove("hidden");
    refreshLearnStart();
  });
  $("#btn-quit-quiz").addEventListener("click", quitQuiz);
  $("#btn-check").addEventListener("click", checkTypedAnswer);
  $("#btn-reveal").addEventListener("click", revealAnswer);
  $("#btn-next").addEventListener("click", nextQuestion);
  $("#category-filter").addEventListener("change", refreshLearnStart);
  $("#only-wrong").addEventListener("change", refreshLearnStart);
  $("#quiz-answer-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); checkTypedAnswer(); }
  });
  $("#self-grade").addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const it = quiz.items[quiz.index];
    applyGrade(it, btn.dataset.grade === "1");
    nextQuestion();
  });

  /* =========================================================================
     VOKABELLISTE
     ========================================================================= */
  function renderList() {
    const q = norm($("#list-search").value);
    const list = $("#vocab-list");
    const filtered = vocab.filter((v) =>
      !q || norm(v.de).includes(q) || norm(v.hr).includes(q) || norm(v.cat).includes(q)
    );
    $("#list-count").textContent = `${vocab.length} Vokabeln gesamt` + (q ? ` · ${filtered.length} Treffer` : "");

    if (vocab.length === 0) {
      list.innerHTML = `<p class="muted">Noch keine Vokabeln. Lege im Reiter „Import" welche an.</p>`;
      return;
    }
    list.innerHTML = filtered
      .map(
        (v) => `
      <div class="vocab-item" data-id="${v.id}">
        <div class="box-badge" title="Lernstufe ${v.box}">${v.box}</div>
        <div class="words">
          <div class="de">${escapeHtml(v.de)}</div>
          <div class="hr">${escapeHtml(v.hr)}</div>
          ${v.cat ? `<span class="cat">${escapeHtml(v.cat)}</span>` : ""}
        </div>
        <div class="actions">
          <button data-act="edit" aria-label="Bearbeiten">✏️</button>
          <button data-act="del" aria-label="Löschen">🗑️</button>
        </div>
      </div>`
      )
      .join("");
  }

  $("#list-search").addEventListener("input", renderList);
  $("#btn-add-vocab").addEventListener("click", () => openEdit(null));
  $("#vocab-list").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-act]");
    if (!btn) return;
    const id = btn.closest(".vocab-item").dataset.id;
    if (btn.dataset.act === "edit") openEdit(id);
    else if (btn.dataset.act === "del") {
      if (confirm("Diese Vokabel löschen?")) {
        vocab = vocab.filter((v) => v.id !== id);
        save(); renderList();
      }
    }
  });

  // Editier-Dialog
  let editingId = null;
  function openEdit(id) {
    editingId = id;
    const dlg = $("#edit-dialog");
    const v = id ? vocab.find((x) => x.id === id) : null;
    $("#edit-title").textContent = id ? "Vokabel bearbeiten" : "Neue Vokabel";
    $("#edit-de").value = v ? v.de : "";
    $("#edit-hr").value = v ? v.hr : "";
    $("#edit-cat").value = v ? v.cat : "";
    $("#cat-datalist").innerHTML = categories().map((c) => `<option value="${escapeHtml(c)}">`).join("");
    dlg.showModal();
    setTimeout(() => $("#edit-de").focus(), 50);
  }
  $("#edit-form").addEventListener("submit", (e) => {
    const action = e.submitter && e.submitter.value;
    if (action !== "save") return; // Abbrechen
    const de = $("#edit-de").value.trim();
    const hr = $("#edit-hr").value.trim();
    const cat = $("#edit-cat").value.trim();
    if (!de || !hr) { e.preventDefault(); toast("Bitte Deutsch und Kroatisch ausfüllen."); return; }
    if (editingId) {
      const v = vocab.find((x) => x.id === editingId);
      v.de = de; v.hr = hr; v.cat = cat;
    } else {
      vocab.push(makeVocab(de, hr, cat));
    }
    save(); renderList();
    toast("Gespeichert.");
  });

  /* =========================================================================
     IMPORT / EXPORT
     ========================================================================= */
  let pendingImport = null; // Array von {de,hr,cat}

  // -- Zeilen aus Roh-Arrays in Vokabel-Objekte --
  function rowsToVocab(rows) {
    const out = [];
    let start = 0;
    // Kopfzeile erkennen
    if (rows.length && looksLikeHeader(rows[0])) start = 1;
    for (let i = start; i < rows.length; i++) {
      const r = rows[i];
      if (!r) continue;
      const de = (r[0] ?? "").toString().trim();
      const hr = (r[1] ?? "").toString().trim();
      const cat = (r[2] ?? "").toString().trim();
      if (!de && !hr) continue;
      out.push({ de, hr, cat });
    }
    return out;
  }
  function looksLikeHeader(row) {
    const a = (row[0] || "").toString().toLowerCase();
    const b = (row[1] || "").toString().toLowerCase();
    return /deutsch|german|de\b/.test(a) && /kroat|croat|hrvatski|hr\b/.test(b);
  }

  // -- CSV/TSV Text parsen (einfacher Parser mit Quote-Support) --
  function parseDelimited(text) {
    // Delimiter erraten
    const firstLine = text.split(/\r?\n/)[0] || "";
    let delim = ",";
    if (firstLine.includes("\t")) delim = "\t";
    else if (firstLine.split(";").length > firstLine.split(",").length) delim = ";";
    return parseCSV(text, delim);
  }
  function parseCSV(text, delim) {
    const rows = [];
    let row = [], field = "", inQ = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQ) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQ = false;
        } else field += c;
      } else {
        if (c === '"') inQ = true;
        else if (c === delim) { row.push(field); field = ""; }
        else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
        else if (c === "\r") { /* skip */ }
        else field += c;
      }
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  // -- Datei einlesen --
  function handleFile(file) {
    const name = file.name.toLowerCase();
    const reader = new FileReader();
    if (name.endsWith(".csv") || name.endsWith(".txt")) {
      reader.onload = () => previewImport(rowsToVocab(parseDelimited(reader.result)));
      reader.readAsText(file, "utf-8");
    } else {
      // Excel via SheetJS
      reader.onload = () => {
        try {
          const wb = XLSX.read(reader.result, { type: "array" });
          const sheet = wb.Sheets[wb.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
          previewImport(rowsToVocab(rows));
        } catch (err) {
          toast("Datei konnte nicht gelesen werden.");
        }
      };
      reader.readAsArrayBuffer(file);
    }
  }

  function previewImport(items) {
    pendingImport = items;
    const box = $("#import-preview");
    const info = $("#import-preview-info");
    if (!items.length) {
      toast("Keine Vokabeln in der Datei gefunden.");
      box.classList.add("hidden");
      return;
    }
    info.textContent = `${items.length} Vokabeln erkannt. Zeigt die ersten ${Math.min(items.length, 8)}:`;
    const head = "<tr><th>Deutsch</th><th>Kroatisch</th><th>Kategorie</th></tr>";
    const body = items.slice(0, 8).map((v) =>
      `<tr><td>${escapeHtml(v.de)}</td><td>${escapeHtml(v.hr)}</td><td>${escapeHtml(v.cat)}</td></tr>`
    ).join("");
    $("#import-preview-table").innerHTML = `<table>${head}${body}</table>`;
    box.classList.remove("hidden");
  }

  function confirmImport() {
    if (!pendingImport) return;
    const mode = segValue("import-mode");
    applyImport(pendingImport, mode);
    pendingImport = null;
    $("#import-preview").classList.add("hidden");
    $("#file-input").value = "";
  }

  function applyImport(items, mode) {
    const valid = items.filter((v) => v.de && v.hr);
    if (mode === "replace") vocab = [];
    let added = 0, skipped = 0;
    const seen = new Set(vocab.map((v) => norm(v.de) + "|" + norm(v.hr)));
    for (const it of valid) {
      const key = norm(it.de) + "|" + norm(it.hr);
      if (seen.has(key)) { skipped++; continue; }
      seen.add(key);
      vocab.push(makeVocab(it.de, it.hr, it.cat));
      added++;
    }
    save();
    toast(`${added} importiert${skipped ? `, ${skipped} Duplikate übersprungen` : ""}.`);
    showView("list");
  }

  // -- Datei-Input & Drag'n'Drop --
  const dropzone = $("#dropzone");
  $("#file-input").addEventListener("change", (e) => {
    if (e.target.files[0]) handleFile(e.target.files[0]);
  });
  ["dragenter", "dragover"].forEach((ev) =>
    dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add("dragover"); })
  );
  ["dragleave", "drop"].forEach((ev) =>
    dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove("dragover"); })
  );
  dropzone.addEventListener("drop", (e) => {
    const f = e.dataTransfer.files[0];
    if (f) handleFile(f);
  });

  $("#btn-confirm-import").addEventListener("click", confirmImport);
  $("#btn-cancel-import").addEventListener("click", () => {
    pendingImport = null;
    $("#import-preview").classList.add("hidden");
    $("#file-input").value = "";
  });

  // -- Text einfügen --
  $("#btn-import-text").addEventListener("click", () => {
    const txt = $("#paste-area").value.trim();
    if (!txt) { toast("Bitte Text einfügen."); return; }
    const rows = parseDelimited(txt);
    const items = rowsToVocab(rows);
    if (!items.length) { toast("Keine Vokabeln erkannt."); return; }
    applyImport(items, "merge");
    $("#paste-area").value = "";
  });

  // -- Export --
  function download(filename, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 100);
  }

  $("#btn-export-csv").addEventListener("click", () => {
    if (!vocab.length) { toast("Keine Vokabeln zum Exportieren."); return; }
    const esc = (s) => `"${(s || "").replace(/"/g, '""')}"`;
    const lines = ["Deutsch,Kroatisch,Kategorie"];
    vocab.forEach((v) => lines.push([v.de, v.hr, v.cat].map(esc).join(",")));
    download("vokabeln.csv", new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
  });

  $("#btn-export-xlsx").addEventListener("click", () => {
    if (!vocab.length) { toast("Keine Vokabeln zum Exportieren."); return; }
    const data = [["Deutsch", "Kroatisch", "Kategorie"]];
    vocab.forEach((v) => data.push([v.de, v.hr, v.cat]));
    const ws = XLSX.utils.aoa_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Vokabeln");
    XLSX.writeFile(wb, "vokabeln.xlsx");
  });

  $("#btn-download-template").addEventListener("click", () => {
    const data = [
      ["Deutsch", "Kroatisch", "Kategorie"],
      ["das Haus", "kuća", "Wohnen"],
      ["der Hund", "pas", "Tiere"],
      ["danke", "hvala", "Höflichkeit"],
    ];
    const ws = XLSX.utils.aoa_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Vokabeln");
    XLSX.writeFile(wb, "vokabel-vorlage.xlsx");
  });

  $("#btn-load-samples").addEventListener("click", () => {
    applyImport(SAMPLE_VOCAB, "merge");
  });

  /* =========================================================================
     STATISTIK
     ========================================================================= */
  function renderStats() {
    const total = vocab.length;
    const learned = vocab.filter((v) => v.box >= MAX_BOX).length;
    const attempts = vocab.reduce((s, v) => s + v.correct + v.wrong, 0);
    const rights = vocab.reduce((s, v) => s + v.correct, 0);
    const rate = attempts ? Math.round((rights / attempts) * 100) : 0;
    const cats = categories().length;

    $("#stat-grid").innerHTML = [
      ["Vokabeln", total],
      ["Gemeistert", learned],
      ["Trefferquote", rate + "%"],
      ["Kategorien", cats],
    ].map(([lbl, num]) => `<div class="stat-box"><div class="num">${num}</div><div class="lbl">${lbl}</div></div>`).join("");

    // Box-Verteilung
    const counts = [0, 0, 0, 0, 0];
    vocab.forEach((v) => counts[Math.min(MAX_BOX, Math.max(1, v.box)) - 1]++);
    const max = Math.max(1, ...counts);
    $("#box-chart").innerHTML = counts.map((c, i) =>
      `<div class="box-row">
         <span class="box-label">Stufe ${i + 1}</span>
         <span class="box-bar-track"><span class="box-bar-fill" style="width:${(c / max) * 100}%"></span></span>
         <span class="box-val">${c}</span>
       </div>`
    ).join("");
  }

  $("#btn-reset-progress").addEventListener("click", () => {
    if (!confirm("Lernfortschritt aller Vokabeln zurücksetzen? Die Vokabeln selbst bleiben erhalten.")) return;
    vocab.forEach((v) => { v.box = 1; v.correct = 0; v.wrong = 0; v.lastSeen = 0; });
    save(); renderStats();
    toast("Fortschritt zurückgesetzt.");
  });
  $("#btn-delete-all").addEventListener("click", () => {
    if (!confirm("Wirklich ALLE Vokabeln löschen? Das kann nicht rückgängig gemacht werden.")) return;
    vocab = []; save(); renderStats(); renderList();
    toast("Alle Vokabeln gelöscht.");
  });

  /* ---------- Utility ---------- */
  function escapeHtml(s) {
    return (s || "").replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  /* ---------- Beispiel-Vokabeln ---------- */
  const SAMPLE_VOCAB = [
    { de: "ja", hr: "da", cat: "Grundwortschatz" },
    { de: "nein", hr: "ne", cat: "Grundwortschatz" },
    { de: "danke", hr: "hvala", cat: "Höflichkeit" },
    { de: "bitte", hr: "molim", cat: "Höflichkeit" },
    { de: "guten Tag", hr: "dobar dan", cat: "Begrüßung" },
    { de: "guten Morgen", hr: "dobro jutro", cat: "Begrüßung" },
    { de: "auf Wiedersehen", hr: "doviđenja", cat: "Begrüßung" },
    { de: "Entschuldigung", hr: "oprostite", cat: "Höflichkeit" },
    { de: "das Haus", hr: "kuća", cat: "Wohnen" },
    { de: "das Wasser", hr: "voda", cat: "Essen & Trinken" },
    { de: "das Brot", hr: "kruh", cat: "Essen & Trinken" },
    { de: "der Kaffee", hr: "kava", cat: "Essen & Trinken" },
    { de: "der Hund", hr: "pas", cat: "Tiere" },
    { de: "die Katze", hr: "mačka", cat: "Tiere" },
    { de: "der Freund", hr: "prijatelj", cat: "Menschen" },
    { de: "die Frau", hr: "žena", cat: "Menschen" },
    { de: "der Mann", hr: "muškarac", cat: "Menschen" },
    { de: "heute", hr: "danas", cat: "Zeit" },
    { de: "morgen", hr: "sutra", cat: "Zeit" },
    { de: "gestern", hr: "jučer", cat: "Zeit" },
    { de: "gut", hr: "dobro", cat: "Adjektive" },
    { de: "schlecht", hr: "loše", cat: "Adjektive" },
    { de: "groß", hr: "velik", cat: "Adjektive" },
    { de: "klein", hr: "malen", cat: "Adjektive" },
    { de: "eins", hr: "jedan", cat: "Zahlen" },
    { de: "zwei", hr: "dva", cat: "Zahlen" },
    { de: "drei", hr: "tri", cat: "Zahlen" },
    { de: "Wie geht es dir?", hr: "Kako si?", cat: "Redewendungen" },
    { de: "Ich verstehe nicht", hr: "Ne razumijem", cat: "Redewendungen" },
    { de: "Ich liebe dich", hr: "Volim te", cat: "Redewendungen" },
  ];

  /* ---------- Service Worker (Offline) ---------- */
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }

  /* ---------- Start ---------- */
  load();
  refreshLearnStart();
  showView("learn");
})();
