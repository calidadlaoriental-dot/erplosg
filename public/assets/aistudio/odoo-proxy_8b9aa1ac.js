module.exports = async function handler(req, res) {
  if (req.method === "GET") {
    return res.status(200).json({
      ok: true,
      service: "odoo-proxy-vercel",
      hasOdooUrl: !!(process.env.ODOO_URL && String(process.env.ODOO_URL).trim()),
    });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  // Obligatorio: sin PROXY_TOKEN el puente queda cerrado.
  const token = process.env.PROXY_TOKEN;
  if (!token) return res.status(503).json({ error: "Falta PROXY_TOKEN en Vercel" });
  if (req.headers["x-appcc-proxy-token"] !== token) {
    return res.status(401).json({ error: "Token no válido" });
  }
  const base = String(process.env.ODOO_URL || "").trim().replace(/\/$/, "");
  if (!base) return res.status(500).json({ error: "Falta ODOO_URL en Vercel" });
  try {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString("utf8") || "{}";
    const up = await fetch(base + "/jsonrpc", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body,
    });
    const text = await up.text();
    res.status(up.status).setHeader("Content-Type", "application/json");
    return res.end(text);
  } catch (e) {
    return res.status(502).json({ error: String(e.message || e) });
  }
};
