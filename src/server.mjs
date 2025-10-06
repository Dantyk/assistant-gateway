import fs from "fs";
import express from "express";
import { loadConfig } from "./core/loader.mjs";
import { semanticQuery, buildIndex } from "./core/semantic/index.mjs";

const app = express();
app.use(express.json());

// Static client under /assistant
app.use("/assistant", express.static("public", { maxAge: "1h", index: "index.html" }));

// API: simple semantic demo (later: orchestration & exec)
app.post("/api/ask", async (req, res) => {
  try {
    const q = (req.body?.q || "").toString();
    if (!q) return res.status(400).json({ error: "Missing q" });
    const cfg = loadConfig();
    // auto-build if index missing
    if (!fs.existsSync("./vecdb/index.json")) await buildIndex(cfg);
    const r = await semanticQuery(cfg, q);
    const best = r.results[0];
    const text = best
      ? `Najbližšie: ${best.domain}:${best.key} (${best.suggested_mode}), score ${best.score}`
      : "Nenašiel som žiadny vhodný cieľ. Skús to upresniť.";
    res.json({ text, candidates: r.results });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e) });
  }
});

// Root redirect to client
app.get("/", (_req, res) => res.redirect("/assistant/"));

const PORT = Number(process.env.PORT || 8088);
app.listen(PORT, () => console.log(`[gw] UI: http://localhost:${PORT}/assistant`));
