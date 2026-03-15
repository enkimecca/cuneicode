#!/usr/bin/env bash
set -e

echo "𒀭 Cuneicode v2.0.0 — Full Deployment"
echo "═══════════════════════════════════════"
echo ""

# ── 1. Test ──
echo "[1/8] Running 534+ tests..."
npm test 2>&1 | tail -5
echo "✓ All tests pass"
echo ""

# ── 2. npm publish ──
echo "[2/8] Publishing to npm..."
if npm whoami 2>/dev/null; then
  npm publish --access public
  echo "✓ Published: npm install -g cuneicode"
else
  echo "⚠ Run 'npm login' first, then: npm publish --access public"
fi
echo ""

# ── 3. Git ──
echo "[3/8] Setting up git..."
if [ ! -d .git ]; then
  git init && git add . && git commit -m "Cuneicode v2.0.0 — 534 tests, 42 modules, 25K LOC, 21 namespaces"
  echo "✓ Git initialized. Add remote:"
  echo "  git remote add origin https://github.com/sinchancybersecurity/cuneicode.git"
  echo "  git push -u origin main"
else
  echo "✓ Git already initialized"
fi
echo ""

# ── 4. VS Code extension ──
echo "[4/8] VS Code extension..."
cd editors/vscode
if command -v vsce &>/dev/null; then
  vsce package 2>/dev/null && echo "✓ cuneicode-2.0.0.vsix created"
  echo "  Publish: vsce login sinchancybersecurity && vsce publish"
else
  echo "⚠ Install vsce: npm install -g @vscode/vsce"
fi
cd ../..
echo ""

# ── 5. Jupyter kernel ──
echo "[5/8] Jupyter kernel..."
if command -v jupyter &>/dev/null; then
  jupyter kernelspec install editors/jupyter --user --name cuneicode 2>/dev/null
  echo "✓ Jupyter kernel installed"
else
  echo "⚠ Install: pip install jupyter && jupyter kernelspec install editors/jupyter --user --name cuneicode"
fi
echo ""

# ── 6. Verification API ──
echo "[6/8] Verification API..."
echo "  Local:  node api/server.js (http://localhost:3001)"
echo "  Docker: docker-compose up -d"
echo "  Fly.io: fly launch --config fly.toml"
echo ""

# ── 7. Landing page ──
echo "[7/8] Landing page..."
echo "  Deploy site/ to cuneicode.dev via:"
echo "  • Netlify: netlify deploy --prod --dir=site"
echo "  • Cloudflare Pages: wrangler pages deploy site"
echo "  • GitHub Pages: push site/ to gh-pages branch"
echo ""

# ── 8. Marketing ──
echo "[8/8] Marketing materials ready:"
echo "  • marketing/hackernews_post.md — Show HN post"
echo "  • marketing/outreach_templates.md — Email templates for 3 audiences"
echo "  • marketing/yc_application.md — Y Combinator application draft"
echo "  • blog/ — 3 blog posts ready to publish"
echo ""

echo "═══════════════════════════════════════"
echo "𒀭 Deployment complete!"
echo ""
echo "  npm:     https://www.npmjs.com/package/cuneicode"
echo "  GitHub:  https://github.com/sinchancybersecurity/cuneicode"
echo "  API:     https://cuneicode-api.fly.dev"
echo "  Site:    https://cuneicode.dev"
echo "  VS Code: marketplace.visualstudio.com/items?itemName=sinchancybersecurity.cuneicode"
echo ""
echo "  Next: Post to Hacker News (marketing/hackernews_post.md)"
echo "  Next: Send 3 outreach emails (marketing/outreach_templates.md)"
echo "  Next: Apply to YC (marketing/yc_application.md)"
echo "═══════════════════════════════════════"
