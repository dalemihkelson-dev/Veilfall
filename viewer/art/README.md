# Faction art staging

Owner-approved visual concepts: Golden Sun, Purple Crescent, Emerald Woodland, Crimson Citadel. These are provisional art identities, not production faction keys.

`settlements/sun-tier1.webp` (79156 bytes) and `sun-tier3.webp` (101174 bytes) are imported from the owner-provided `veilfall-art-package.zip` with its manifest.json SHA-256 entries verified (see PROVENANCE.md; `test/viewer-art.test.js` pins the hashes). The seven reference WebP sheets remain separate concept art and are not committed; do not use their opaque backgrounds as map sprites.

Integration: inspect current replay city population p, cap, w and owning faction metadata before selecting artwork. Do not equate faction with seat index, especially in custom lineups. Use explicit opt-in art mapping and the existing procedural drawCity fallback for missing images, unknown faction or low zoom. Preserve territory borders, markers, fog, camera and imported replay behavior. Use fixed local asset paths; never load replay-supplied URLs. Test loading failure, old replays, high DPI, low zoom and performance. No rules, public deployment or paid resources.
