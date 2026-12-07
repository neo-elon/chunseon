const reply = (data, status = 200) => Response.json(data, {
  status, headers: { "cache-control": "no-store" },
});
const error = (message, status) => reply({ error: message }, status);

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const profiles = new Map([["sungyu", "순규"], ["jiyeon", "지연"], ["yanggyu", "양규"]]);

function selectedProfile(request) {
  const profile = request.headers.get("x-family-profile");
  const name = profiles.get(profile);
  return name ? { id: "family:" + profile, name } : null;
}

function entryValues(data) {
  if (!data || typeof data !== "object") return null;
  const values = ["word", "meaning", "example"].map((key) => typeof data[key] === "string" ? data[key].trim() : null);
  if (data.episode !== undefined && (typeof data.episode !== "string" || data.episode.trim().length > 12000)) return null;
  return values[0] && values.every((value) => value !== null) &&
    values[0].length <= 200 && values.slice(1).every((value) => value.length <= 12000) ? [...values, data.episode?.trim() ?? null] : null;
}

// The previous private version had one writer, Yanggyu.
const ownsEntry = "(author_id = ? OR (author_id NOT LIKE 'family:%' AND ? = 'family:yanggyu'))";

async function api(request, url, db, user) {
  const { method } = request;
  if (method !== "GET" && request.headers.get("origin") !== url.origin) return error("요청을 확인할 수 없습니다.", 403);
  await db.prepare("CREATE TABLE IF NOT EXISTS entry_history (id INTEGER PRIMARY KEY, entry_id TEXT NOT NULL, editor TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, word TEXT NOT NULL, meaning TEXT NOT NULL, example TEXT NOT NULL)").run();
  if (url.pathname === "/api/entries" && method === "GET") {
    const [entries, opinions, history] = await db.batch([
      db.prepare(`SELECT id, CASE WHEN author_id LIKE 'family:%' THEN author_name ELSE '양규' END AS author,
        ${ownsEntry} AS mine, word, meaning, example, episode FROM entries`).bind(user.id, user.id),
      db.prepare("SELECT id, entry_id, author_name AS author, author_name = ? AS mine, body FROM opinions ORDER BY created_at, rowid").bind(user.name),
      db.prepare("SELECT entry_id, editor, changed_at, word, meaning, example FROM entry_history ORDER BY id DESC"),
    ]);
    const byEntry = new Map(entries.results.map((entry) => [entry.id, { ...entry, opinions: [], history: [] }]));
    for (const { entry_id, ...opinion } of opinions.results) byEntry.get(entry_id)?.opinions.push(opinion);
    for (const { entry_id, ...change } of history.results) byEntry.get(entry_id)?.history.push(change);
    return reply({ name: user.name, entries: [...byEntry.values()] });
  }
  const match = url.pathname.match(/^\/api\/entries\/([a-f0-9-]{36})(\/opinions(?:\/([a-f0-9-]{36}))?)?$/i);
  if (!match) return error("항목을 찾을 수 없습니다.", 404);
  const [, id, opinions, opinionId] = match;
  if (opinionId && !uuidPattern.test(opinionId)) return error("항목을 찾을 수 없습니다.", 404);
  if (opinionId && method === "DELETE") {
    const result = await db.prepare("DELETE FROM opinions WHERE id = ? AND entry_id = ? AND author_name = ?")
      .bind(opinionId, id, user.name).run();
    return result.meta.changes ? reply({ id: opinionId }) : error("작성자만 삭제할 수 있습니다.", 403);
  }
  if (!opinions && method === "DELETE") {
    const result = await db.prepare(`DELETE FROM entries WHERE id = ? AND ${ownsEntry}`).bind(id, user.id, user.id).run();
    return result.meta.changes ? reply({ id }) : error("작성자만 삭제할 수 있습니다.", 403);
  }
  if (!["POST", "PUT"].includes(method)) return error("지원하지 않는 요청입니다.", 405);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return error("입력 내용을 확인해 주세요.", 415);
  const data = await request.json().catch(() => null);
  if ((opinions && !opinionId && method === "POST") || (opinionId && method === "PUT")) {
    const body = typeof data?.body === "string" ? data.body.trim() : "";
    if (!body || body.length > 4000) return error("에피소드를 1~4,000자로 적어 주세요.", 400);
    if (opinionId) {
      const result = await db.prepare("UPDATE opinions SET body = ? WHERE id = ? AND entry_id = ? AND author_name = ?")
        .bind(body, opinionId, id, user.name).run();
      return result.meta.changes ? reply({ id: opinionId }) : error("작성자만 수정할 수 있습니다.", 403);
    }
    if (data.id !== undefined && (typeof data.id !== "string" || !uuidPattern.test(data.id))) {
      return error("에피소드 번호를 확인할 수 없습니다.", 400);
    }
    const episodeId = data.id ?? crypto.randomUUID();
    const result = await db.prepare(`
      INSERT INTO opinions (id, entry_id, author_name, body)
      SELECT ?, id, ?, ? FROM entries WHERE id = ? ON CONFLICT(id) DO NOTHING
    `).bind(episodeId, user.name, body, id).run();
    if (result.meta.changes) return reply({ id }, 201);
    const existing = await db.prepare("SELECT entry_id, author_name, body FROM opinions WHERE id = ?")
      .bind(episodeId).first();
    if (!existing) return error("이 표현이 삭제되었습니다.", 404);
    return existing.entry_id === id && existing.author_name === user.name && existing.body === body
      ? reply({ id }) : error("이미 등록된 에피소드 번호입니다.", 409);
  }
  if (opinions) return error("지원하지 않는 요청입니다.", 405);
  const values = entryValues(data);
  if (!values) return error("표현, 뜻풀이, 예문, 에피소드의 입력 내용을 확인해 주세요.", 400);
  if (method === "POST") {
    const result = await db.prepare(`
      INSERT INTO entries (id, author_id, author_name, word, meaning, example, episode)
      VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, '')) ON CONFLICT(id) DO NOTHING
    `).bind(id, user.id, user.name, ...values).run();
    if (result.meta.changes) return reply({ id }, 201);
    const existing = await db.prepare(`SELECT 1 AS owned FROM entries WHERE id = ? AND ${ownsEntry}`).bind(id, user.id, user.id).first();
    return existing ? reply({ id }) : error("이미 등록된 항목입니다.", 409);
  }
  const [word, meaning, example, episode] = values;
  const [, result] = await db.batch([
    db.prepare("INSERT INTO entry_history (entry_id, editor, word, meaning, example) SELECT id, ?, word, meaning, example FROM entries WHERE id = ? AND (word != ? OR meaning != ? OR example != ?)").bind(user.name, id, word, meaning, example),
    db.prepare(`UPDATE entries SET word = ?, meaning = ?, example = ?, episode = CASE WHEN ${ownsEntry} THEN COALESCE(?, episode) ELSE episode END WHERE id = ?`).bind(word, meaning, example, user.id, user.id, episode, id),
  ]);
  return result.meta.changes ? reply({ id }) : error("이 표현을 찾을 수 없습니다.", 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      const user = selectedProfile(request);
      if (!user) return error("먼저 이름을 선택해 주세요.", 400);
      try { return await api(request, url, env.DB, user); }
      catch (cause) {
        console.error(cause);
        return error("사전을 불러오거나 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.", 500);
      }
    }
    const asset = Object.hasOwn(assets, url.pathname) ? assets[url.pathname] : null;
    if (!asset) return new Response("Not found", { status: 404 });
    return new Response(Uint8Array.from(atob(asset.content), (character) => character.charCodeAt(0)), {
      headers: { "content-type": asset.type, "cache-control": "no-cache" },
    });
  },
};
