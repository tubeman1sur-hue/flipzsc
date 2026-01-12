import { listSongs, putSong, deleteSong, renumberOrders } from "./db.js";

const appEl = document.getElementById("app");
const hdrTitle = document.getElementById("hdrTitle");
const hdrActions = document.getElementById("hdrActions");

const state = {
  route: { name: "list", id: null },
  songs: [],
};

function uuid() {
  return crypto.randomUUID?.() ?? String(Date.now()) + Math.random().toString(16).slice(2);
}
function nowIso() { return new Date().toISOString(); }

function setHeader(title, actions = []) {
  hdrTitle.textContent = title;
  hdrActions.innerHTML = "";
  for (const a of actions) hdrActions.appendChild(a);
}

function btn(label, opts = {}) {
  const b = document.createElement("button");
  b.className = "btn" + (opts.variant ? " " + opts.variant : "");
  b.textContent = label;
  if (opts.onClick) b.addEventListener("click", opts.onClick);
  return b;
}

function navigate(name, id = null) {
  state.route = { name, id };
  render();
}

async function loadSongs() {
  state.songs = await listSongs();
  if (state.songs.some(s => typeof s.order !== "number")) {
    await renumberOrders();
    state.songs = await listSongs();
  }
  state.songs.sort((a,b)=> (a.order ?? 0) - (b.order ?? 0));
}

/**
 * 仕様：ギャラリーで選択した画像を「端末内に保持」
 * - file inputで取得した File（=Blob）を、そのまま IndexedDB に保存
 * - これによりギャラリー側で画像が消えても（元ファイルの参照ではないので）保持されます
 */
async function fileToBlob(file) {
  // FileはBlob互換なのでそのまま保存できる
  // ただし念のため slice でコピーしておく（ブラウザ実装差の保険）
  return file.slice(0, file.size, file.type || "image/*");
}

// -------------------- UI: List --------------------
function screenList() {
  setHeader("曲リスト", [
    btn("追加", { variant: "primary", onClick: () => navigate("edit", "new") }),
  ]);

  const wrap = document.createElement("div");
  wrap.className = "list";

  const addCard = document.createElement("div");
  addCard.className = "addCard";
  addCard.innerHTML = `
    <div>
      <div class="label">＋ 曲を追加する</div>
      <div class="hint">Sectionごとにスクショを選んで保存</div>
    </div>
    <div class="pill">NEW</div>
  `;
  addCard.addEventListener("click", () => navigate("edit", "new"));
  wrap.appendChild(addCard);

  const listEl = document.createElement("div");
  listEl.id = "songList";
  listEl.className = "list";

  for (const s of state.songs) {
    const card = document.createElement("div");
    card.className = "card";
    card.dataset.id = s.id;

    const secCount = (s.sections?.length ?? 0);
    const sub = secCount ? `Sections: ${secCount}` : "未登録（タップで編集）";

    card.innerHTML = `
      <div class="meta">
        <div class="name">${escapeHtml(s.title || "(no title)")}</div>
        <div class="sub">${escapeHtml(sub)}</div>
      </div>
      <div class="handle" title="長押ししてドラッグ">≡</div>
    `;

    card.addEventListener("click", (e) => {
      if (e.target?.classList?.contains("handle")) return;
      if ((s.sections?.length ?? 0) > 0) navigate("view", s.id);
      else navigate("edit", s.id);
    });

    listEl.appendChild(card);
  }
  wrap.appendChild(listEl);

  new Sortable(listEl, {
    animation: 150,
    handle: ".handle",
    delay: 150,
    delayOnTouchOnly: true,
    onEnd: async () => {
      const ids = Array.from(listEl.children).map(el => el.dataset.id);
      let order = 1000;
      for (const id of ids) {
        const song = state.songs.find(s => s.id === id);
        if (!song) continue;
        song.order = order;
        order += 1000;
        song.updatedAt = nowIso();
        await putSong(song);
      }
      await loadSongs();
    },
  });

  return wrap;
}

// -------------------- UI: Editor (screenshot sections) --------------------
function screenEdit(songId) {
  const isNew = songId === "new";
  const existing = !isNew ? state.songs.find(s => s.id === songId) : null;

  const song = isNew
    ? {
        id: uuid(),
        title: "",
        sections: [],
        order: (state.songs.at(-1)?.order ?? 0) + 1000,
        updatedAt: nowIso(),
      }
    : structuredClone(existing); // 編集中はコピー

  if (!song) {
    const d = document.createElement("div");
    d.textContent = "曲が見つかりません。";
    return d;
  }

  setHeader(isNew ? "曲を追加" : "曲を編集", [
    btn("戻る", { onClick: () => navigate("list") }),
  ]);

  const form = document.createElement("div");
  form.className = "form";

  const title = inputField("タイトル（必須）", "例：奏", song.title);

  const help = document.createElement("div");
  help.className = "help";
  help.innerHTML = `
    <div><b>仕様（スクショ方式）</b></div>
    <div>・Sectionごとに、ギャラリーからスクリーンショット画像を選びます。</div>
    <div>・選んだ画像は<b>端末内(IndexedDB)</b>にコピー保存されるため、ギャラリーから画像を削除してもアプリ内では残ります。</div>
    <div class="dangerText">※ Chromeの「サイトデータ削除」や端末初期化で消えるので、後でバックアップ機能追加を推奨します。</div>
  `;

  const sectionsWrap = document.createElement("div");
  sectionsWrap.className = "sections";

  function renderSections() {
    sectionsWrap.innerHTML = "";
    song.sections = song.sections ?? [];

    song.sections.forEach((sec, idx) => {
      const card = document.createElement("div");
      card.className = "secCard";

      const top = document.createElement("div");
      top.className = "secTop";
      const ttl = document.createElement("div");
      ttl.className = "secTitle";
      ttl.textContent = `Section ${idx + 1}`;

      const del = btn("削除", { variant: "danger", onClick: () => {
        song.sections.splice(idx, 1);
        renderSections();
      }});

      top.append(ttl, del);

      const labelField = inputField("ラベル（任意）", "例：Intro / Aメロ / サビ", sec.label ?? "");
      labelField.input.addEventListener("input", () => {
        sec.label = labelField.input.value;
      });

      const fileRow = document.createElement("div");
      fileRow.className = "row";

      const file = document.createElement("input");
      file.type = "file";
      file.accept = "image/*";
      file.capture = "environment"; // 端末によってはカメラ選択も出る
      fileRow.appendChild(file);

      const preview = document.createElement("div");
      preview.className = "preview";

      let previewUrl = null;
      const setPreview = () => {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        preview.innerHTML = "";
        if (sec.imageBlob) {
          previewUrl = URL.createObjectURL(sec.imageBlob);
          const img = document.createElement("img");
          img.src = previewUrl;
          img.alt = "section image";
          preview.appendChild(img);
        } else {
          preview.textContent = "画像未選択（ギャラリーから選択）";
        }
      };

      setPreview();

      file.addEventListener("change", async () => {
        const f = file.files?.[0];
        if (!f) return;
        sec.imageType = f.type || "image/*";
        sec.imageBlob = await fileToBlob(f);
        setPreview();
      });

      const grid = document.createElement("div");
      grid.className = "secGrid";
      grid.append(labelField.wrap, fileRow, preview);

      card.append(top, grid);
      sectionsWrap.appendChild(card);
    });
  }

  const addSecBtn = btn("＋ Sectionを追加", { variant: "primary", onClick: () => {
    song.sections = song.sections ?? [];
    song.sections.push({
      id: uuid(),
      label: "",
      imageType: "",
      imageBlob: null,
    });
    renderSections();
  }});

  const saveBtn = btn("保存", { variant: "primary", onClick: async () => {
    const t = title.input.value.trim();
    if (!t) { alert("タイトルを入力してください"); return; }

    // バリデーション：画像が無いsectionを除外（誤タップ対策）
    const cleaned = (song.sections ?? []).filter(s => s?.imageBlob);
    if (cleaned.length === 0) {
      alert("少なくとも1つのSection画像を選択してください。");
      return;
    }

    const toSave = {
      ...existing,
      ...song,
      title: t,
      sections: cleaned.map(s => ({
        id: s.id ?? uuid(),
        label: s.label ?? "",
        imageType: s.imageType ?? "",
        imageBlob: s.imageBlob, // Blobをそのまま保存（ギャラリーから消えても保持）
      })),
      updatedAt: nowIso(),
    };

    await putSong(toSave);
    await loadSongs();
    navigate("view", toSave.id);
  }});

  const delSongBtn = !isNew ? btn("曲を削除", { variant: "danger", onClick: async () => {
    if (!confirm("この曲を削除しますか？")) return;
    await deleteSong(song.id);
    await loadSongs();
    navigate("list");
  }}) : null;

  // 初期：Sectionが無ければ1つ作っておく
  if (!song.sections || song.sections.length === 0) {
    song.sections = [{ id: uuid(), label: "", imageType: "", imageBlob: null }];
  }

  renderSections();

  const actionsRow = document.createElement("div");
  actionsRow.className = "row";
  actionsRow.append(addSecBtn, saveBtn);
  if (delSongBtn) actionsRow.append(delSongBtn);

  form.append(title.wrap, help, sectionsWrap, actionsRow);
  return form;
}

// -------------------- UI: Viewer (page turn) --------------------
function screenView(songId) {
  const song = state.songs.find(s => s.id === songId);
  if (!song) {
    const d = document.createElement("div");
    d.textContent = "曲が見つかりません。";
    return d;
  }

  const pages = (song.sections ?? []).filter(s => s?.imageBlob);
  if (pages.length === 0) {
    navigate("edit", song.id);
    return document.createElement("div");
  }

  let pageIndex = 0;
  let currentUrl = null;

  const wrap = document.createElement("div");
  wrap.className = "viewerWrap";

  setHeader("表示", [
    btn("戻る", { onClick: () => navigate("list") }),
    btn("編集", { variant: "primary", onClick: () => navigate("edit", song.id) }),
  ]);

  const vh = document.createElement("div");
  vh.className = "viewerHeader";
  const title = document.createElement("div");
  title.className = "songTitle";
  title.textContent = song.title;

  const pageInfo = document.createElement("div");
  pageInfo.className = "pageInfo";
  vh.append(title, pageInfo);

  const page = document.createElement("div");
  page.className = "page";

  const badge = document.createElement("div");
  badge.className = "sectionBadge";
  badge.style.display = "none";
  page.appendChild(badge);

  const img = document.createElement("img");
  img.className = "sheetImg";
  page.appendChild(img);

  const prevZone = document.createElement("div");
  prevZone.className = "tapZone prev";
  const nextZone = document.createElement("div");
  nextZone.className = "tapZone next";
  page.append(prevZone, nextZone);

  const footer = document.createElement("div");
  footer.className = "footerBar";
  footer.innerHTML = `
    <div class="pill">上：前 / 下：次</div>
    <div class="pill">スクショ表示</div>
  `;

  function draw() {
    const p = pages[pageIndex];
    pageInfo.textContent = `${pageIndex + 1} / ${pages.length}`;

    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = URL.createObjectURL(p.imageBlob);
    img.src = currentUrl;

    const label = (p.label ?? "").trim();
    if (label) {
      badge.textContent = label;
      badge.style.display = "block";
    } else {
      badge.style.display = "none";
    }
  }

  prevZone.addEventListener("click", () => {
    if (pageIndex > 0) { pageIndex--; draw(); }
  });
  nextZone.addEventListener("click", () => {
    if (pageIndex < pages.length - 1) { pageIndex++; draw(); }
  });

  // 画面が閉じられたらURL解放
  window.addEventListener("beforeunload", () => {
    if (currentUrl) URL.revokeObjectURL(currentUrl);
  });

  draw();
  wrap.append(vh, page, footer);
  return wrap;
}

// -------------------- Helpers --------------------
function inputField(label, placeholder, value) {
  const wrap = document.createElement("div");
  wrap.className = "field";
  const lab = document.createElement("label");
  lab.textContent = label;
  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = placeholder;
  input.value = value ?? "";
  wrap.append(lab, input);
  return { wrap, input };
}

function escapeHtml(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

// -------------------- bootstrap --------------------
async function ensureSeed() {
  await loadSongs();
  if (state.songs.length === 0) {
    const seed = {
      id: uuid(),
      title: "サンプル（編集してスクショを追加）",
      sections: [],
      order: 1000,
      updatedAt: nowIso(),
    };
    await putSong(seed);
    await loadSongs();
  }
}

async function render() {
  await loadSongs();
  appEl.innerHTML = "";
  const r = state.route;

  if (r.name === "list") appEl.appendChild(screenList());
  if (r.name === "edit") appEl.appendChild(screenEdit(r.id));
  if (r.name === "view") appEl.appendChild(screenView(r.id));
}

(async function init() {
  await ensureSeed();
  render();
})();
