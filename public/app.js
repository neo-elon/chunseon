const find = (id) => document.getElementById(id);
const fields = ["word", "meaning", "example", "episode"];
const form = find("editor");
const opinion = find("opinion");
const opinionForm = find("opinion-form");
const addOpinion = find("add-opinion");
const localKey = "hwangdo-dictionary-v1";
const pageSize = 5;
let listLimit = pageSize;
let entries = [];
let selected = null;
let pendingId = null;
let pendingEpisode = null;
let editingEpisode = null;
const searchText = new WeakMap();
let dirty = false;
let busy = false;
let ready = false;
let profile = "";
let currentName = "";

function status(message) {
  find("status").textContent = message;
}

async function request(path = "", method = "GET", body) {
  const response = await fetch("/api/entries" + path, {
    method,
    headers: {
      "X-Family-Profile": profile,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(data?.error || "요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
  return data;
}

function normalizeSearch(value) {
  return value.trim().normalize().toLocaleLowerCase("ko");
}

function matchesSearch(entry, query) {
  if (!searchText.has(entry)) {
    searchText.set(entry, fields.map((key) => normalizeSearch(entry[key] ?? "")));
  }
  return searchText.get(entry).some((value) => value.includes(query));
}

function renderList() {
  const query = normalizeSearch(find("search").value);
  const matches = query ? entries.filter((entry) => matchesSearch(entry, query)).sort((a, b) => a.word.localeCompare(b.word, "ko")) : entries;
  const items = matches.slice(0, listLimit).map((entry) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = entry.word;
    if (entry.id === selected) button.setAttribute("aria-current", "true");
    button.addEventListener("click", () => openEntry(entry.id));
    item.append(button);
    return item;
  });
  find("entries").replaceChildren(...items);
  find("show-more").hidden = matches.length <= listLimit;
  find("empty").textContent = items.length || !ready ? "" : query ? "검색 결과가 없습니다." : "아직 기록한 표현이 없습니다.";
}

function controls() {
  const entry = entries.find(({ id }) => id === selected);
  const writable = true;
  find("save").hidden = !writable;
  find("remove").hidden = !entry?.mine;
  for (const field of fields) find(field).readOnly = busy || (field === "episode" && entry && !entry.mine);
  for (const id of ["save", "remove", "post", "new", "import"]) find(id).disabled = busy || !ready;
  opinion.readOnly = busy;
  addOpinion.disabled = busy || !ready;
  find("cancel-opinion").disabled = busy;
  for (const button of find("opinions").querySelectorAll("button")) button.disabled = busy;
}

function openEntry(id, force = false) {
  if (!force && (busy || (id && id === selected))) return;
  if (!force && (dirty || opinion.value.trim()) && !confirm("저장하지 않은 입력을 취소할까요?")) return;
  selected = id;
  pendingId = null;
  pendingEpisode = null;
  const entry = entries.find((item) => item.id === selected);
  for (const field of fields) find(field).value = entry?.[field] ?? "";
  find("word").setCustomValidity("");
  closeOpinionForm();
  dirty = false;
  const editorTitle = find("editor-title");
  editorTitle.textContent = entry ? "함께 다듬기" : "새 표현";
  editorTitle.hidden = Boolean(entry);
  find("discussion").hidden = !entry;
  addOpinion.hidden = !entry;
  find("word").labels[0].textContent = entry ? `표현 (최초 등록 : ${entry.author})` : "표현";
  status("");
  find("opinions").replaceChildren(...(entry?.opinions ?? []).map(({ id: episodeId, author, body, mine }) => {
    const item = document.createElement("li");
    const name = document.createElement("strong");
    const text = document.createElement("p");
    name.textContent = author;
    text.textContent = body;
    item.append(name, text);
    if (mine && episodeId) {
      const buttons = document.createElement("div");
      buttons.className = "form-buttons episode-actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = "수정";
      edit.addEventListener("click", () => {
        if (opinion.value.trim() && !confirm("저장하지 않은 에피소드 입력을 취소할까요?")) return;
        closeOpinionForm();
        openOpinionForm(episodeId);
        opinion.value = body;
        opinion.focus();
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "삭제";
      remove.addEventListener("click", () => {
        if (!confirm("이 에피소드를 삭제할까요?")) return;
        run(async () => {
          await request("/" + selected + "/opinions/" + episodeId, "DELETE");
          const entry = entries.find(({ id }) => id === selected);
          entry.opinions = entry.opinions.filter(({ id }) => id !== episodeId);
          if (editingEpisode === episodeId) closeOpinionForm();
          item.remove();
          status("에피소드를 삭제했습니다.");
        });
      });
      buttons.append(edit, remove);
      item.append(buttons);
    }
    return item;
  }));
  const history = find("history");
  history.hidden = !entry?.history?.length;
  find("history-list").replaceChildren(...(entry?.history ?? []).map(change => {
    const item = document.createElement("li");
    item.textContent = `${change.editor} · ${change.changed_at} UTC\n이전 표현: ${change.word}\n이전 뜻풀이: ${change.meaning}\n이전 예문: ${change.example}`;
    item.style.whiteSpace = "pre-wrap";
    return item;
  }));
  controls();
  renderList();
}

async function refresh() {
  const data = await request();
  const fresh = new Map(data.entries.map((entry) => [entry.id, entry]));
  const retained = entries.flatMap(({ id }) => {
    const entry = fresh.get(id);
    if (!entry) return [];
    fresh.delete(id);
    return [entry];
  });
  const added = [...fresh.values()];
  for (let index = added.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [added[index], added[other]] = [added[other], added[index]];
  }
  entries = [...added, ...retained];
  currentName = data.name;
  ready = true;
}

async function run(action) {
  if (busy || !ready) return;
  busy = true;
  controls();
  try { await action(); }
  catch (error) { status(error.message); }
  finally { busy = false; controls(); }
}

form.addEventListener("input", () => {
  dirty = true;
  find("word").setCustomValidity("");
  status("저장 전");
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (find("save").hidden) return;
  const values = Object.fromEntries(fields.map((key) => [key, find(key).value.trim()]));
  if (!values.word) {
    find("word").setCustomValidity("표현을 입력해 주세요.");
    find("word").reportValidity();
    return;
  }
  run(async () => {
    const id = selected ?? (pendingId ??= crypto.randomUUID());
    const opinionDraft = opinion.value;
    const episodeBeingEdited = editingEpisode;
    if (selected && !entries.find(e => e.id === selected)?.mine) delete values.episode;
    await request("/" + id, selected ? "PUT" : "POST", values);
    dirty = false;
    await refresh();
    reopenWithEpisodeDraft(id, opinionDraft, episodeBeingEdited);
  });
});
find("remove").addEventListener("click", () => {
  if (!selected || !confirm("이 표현을 삭제할까요?")) return;
  run(async () => {
    await request("/" + selected, "DELETE");
    await refresh();
    openEntry(null, true);
    status("표현을 삭제했습니다.");
  });
});
function reopenWithEpisodeDraft(id, draft, episodeId) {
  openEntry(id, true);
  if (!draft) return;
  openOpinionForm(episodeId);
  opinion.value = draft;
}

function closeOpinionForm() {
  editingEpisode = null;
  pendingEpisode = null;
  opinion.value = "";
  opinionForm.hidden = true;
  addOpinion.hidden = !selected;
  addOpinion.setAttribute("aria-expanded", "false");
}

function openOpinionForm(episodeId = null) {
  editingEpisode = episodeId;
  opinion.labels[0].textContent = episodeId ? "내 에피소드 수정" : "내 기억 보태기";
  opinionForm.hidden = false;
  addOpinion.hidden = true;
  addOpinion.setAttribute("aria-expanded", "true");
}

addOpinion.addEventListener("click", () => {
  openOpinionForm();
  opinion.focus();
});
find("cancel-opinion").addEventListener("click", () => {
  closeOpinionForm();
  addOpinion.focus();
});
opinionForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!selected) return;
  if (dirty) {
    status("표현의 수정 내용을 먼저 저장해 주세요.");
    return;
  }
  run(async () => {
    const body = opinion.value.trim();
    const path = "/" + selected + "/opinions";
    if (editingEpisode) {
      await request(path + "/" + editingEpisode, "PUT", { body });
      const entry = entries.find(({ id }) => id === selected);
      entry.opinions.find(({ id }) => id === editingEpisode).body = body;
    } else {
      if (pendingEpisode?.body !== body) pendingEpisode = { id: crypto.randomUUID(), body };
      await request(path, "POST", pendingEpisode);
      const entry = entries.find(({ id }) => id === selected);
      entry.opinions.push({ ...pendingEpisode, author: currentName, mine: true });
    }
    openEntry(selected, true);
    status("에피소드를 저장했습니다.");
    addOpinion.focus();
  });
});
find("new").addEventListener("click", () => { openEntry(null); if (!dirty) find("word").focus(); });
find("search").addEventListener("input", () => {
  listLimit = pageSize;
  renderList();
});
find("show-more").addEventListener("click", () => {
  const firstAdded = listLimit;
  listLimit += pageSize;
  renderList();
  find("entries").children[firstAdded]?.querySelector("button").focus();
});
window.addEventListener("beforeunload", (event) => {
  if (!dirty && !opinion.value.trim()) return;
  event.preventDefault();
  event.returnValue = true;
});

let local = [];
try {
  const data = JSON.parse(localStorage.getItem(localKey) || "[]");
  if (Array.isArray(data)) local = data;
} catch {}
find("import").hidden = !local.length;
find("import").addEventListener("click", () => {
  if (dirty || opinion.value.trim()) {
    status("현재 입력을 저장한 뒤 가져와 주세요.");
    return;
  }
  if (!confirm("이 브라우저에 저장된 표현을 선택한 사람의 이름으로 가져올까요?")) return;
  run(async () => {
    for (const entry of local) await request("/" + encodeURIComponent(entry.id), "POST", entry);
    await refresh();
    openEntry(selected, true);
    find("import").hidden = true;
    status("이 브라우저의 표현을 가져왔습니다.");
  });
});
const picker = find("family-picker");
const profileMenu = find("profile-menu");
const menuTrigger = profileMenu.querySelector("summary");

function formatDictionary(entries) {
  const sections = [...entries].sort((a, b) => a.word.localeCompare(b.word, "ko")).map((entry) => {
    const lines = [
      entry.word,
      "작성자: " + entry.author,
      "뜻풀이: " + (entry.meaning || ""),
      "예문: " + (entry.example || ""),
      "에피소드: " + (entry.episode || ""),
    ];
    for (const { author, body } of entry.opinions ?? []) {
      lines.push("", "추가 에피소드 (" + author + ")", body);
    }
    return lines.join("\n");
  });
  return ["강춘선 여사의 황도말 사전", ...sections].join("\n\n").replace(/\r?\n/g, "\r\n") + "\r\n";
}

const exportButton = find("export-dictionary");
const exportStatus = find("export-status");
exportButton.addEventListener("click", async () => {
  exportButton.disabled = true;
  exportButton.textContent = "내보내는 중…";
  exportStatus.hidden = true;
  try {
    const { entries: allEntries } = await request();
    if (!allEntries.length) {
      exportStatus.textContent = "등록된 표현이 없습니다.";
      exportStatus.hidden = false;
      return;
    }
    const url = URL.createObjectURL(new Blob(["\uFEFF", formatDictionary(allEntries)], {
      type: "text/plain;charset=utf-8",
    }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "황도말 사전.txt";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    exportStatus.textContent = error.message;
    exportStatus.hidden = false;
  } finally {
    exportButton.disabled = false;
    exportButton.textContent = "원고 내보내기";
  }
});

profileMenu.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !profileMenu.open) return;
  profileMenu.open = false;
  menuTrigger.focus();
});
document.addEventListener("click", (event) => {
  if (profileMenu.open && !profileMenu.contains(event.target)) profileMenu.open = false;
});
const dictionary = find("dictionary");
const familyStatus = find("family-status");
const profileButtons = [...picker.querySelectorAll("[data-profile]")];

for (const button of profileButtons) {
  button.addEventListener("click", async () => {
    profile = button.dataset.profile;
    profileButtons.forEach((choice) => { choice.disabled = true; });
    familyStatus.textContent = "사전을 불러오는 중…";
    try {
      await refresh();
      find("search").value = "";
      listLimit = pageSize;
      openEntry(null, true);
      find("import").hidden = !local.length || local.every(({ id }) => entries.some((entry) => entry.id === id));
      picker.hidden = true;
      dictionary.hidden = false;
      profileMenu.hidden = false;
      find("new").focus();
    } catch (error) {
      familyStatus.textContent = error.message;
    } finally {
      profileButtons.forEach((choice) => { choice.disabled = false; });
    }
  });
}

controls();
