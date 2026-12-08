const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.nchc.org.tw/api/interpreter"
];

export default async (request) => {
  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "POSTで送信してください。" }), {
      status: 405, headers: { "content-type": "application/json; charset=utf-8", "allow": "POST" }
    });
  }

  let payload;
  try { payload = await request.json(); }
  catch { return json({ error: "送信データをJSONとして読み取れません。" }, 400); }

  const polygon = payload?.polygon;
  if (!Array.isArray(polygon) || polygon.length < 3 || polygon.length > 250) {
    return json({ error: "範囲の座標が不正です（3〜250点が必要です）。" }, 400);
  }
  for (const p of polygon) {
    if (!Array.isArray(p) || p.length !== 2 ||
        !Number.isFinite(p[0]) || !Number.isFinite(p[1]) ||
        Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180) {
      return json({ error: "範囲の座標に不正な値があります。" }, 400);
    }
  }

  const poly = polygon.map(([lat, lon]) => `${lat} ${lon}`).join(" ");
  const query = `[out:json][timeout:45];(way["building"](poly:"${poly}");relation["building"](poly:"${poly}"););out center tags;`;
  const errors = [];

  for (const endpoint of ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 55000);
    try {
      const upstream = await fetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
          "user-agent": "VisitManagementMap/1.0 (Netlify Function)"
        },
        body: "data=" + encodeURIComponent(query),
        signal: controller.signal
      });
      const text = await upstream.text();
      if (!upstream.ok) throw new Error(`検索サーバー応答 ${upstream.status}`);
      let data;
      try { data = JSON.parse(text); }
      catch { throw new Error("検索サーバーからJSON以外の応答が返りました"); }
      if (!Array.isArray(data.elements)) throw new Error("建物データの形式が不正です");

      const elements = data.elements.map(el => {
        const lat = el.center?.lat ?? el.lat;
        const lon = el.center?.lon ?? el.lon;
        return { type: el.type, id: el.id, lat, lon, tags: el.tags || {} };
      }).filter(el => Number.isFinite(el.lat) && Number.isFinite(el.lon));

      return json({ elements, count: elements.length, source: new URL(endpoint).hostname }, 200);
    } catch (error) {
      errors.push(`${new URL(endpoint).hostname}: ${error.name === "AbortError" ? "タイムアウト" : error.message}`);
    } finally {
      clearTimeout(timer);
    }
  }
  return json({ error: "建物検索先すべてに接続できませんでした。 " + errors.join(" / ") }, 502);
};

function json(value, status) {
  return new Response(JSON.stringify(value), {
    status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}
