#!/bin/bash
# Project restructuring script

cd ~/assistant-gateway || exit 1

echo "🔄 Starting project restructuring..."

# 1. Move system_prompt.md
echo "📁 Moving config/system_prompt.md → prompts/system_prompt.md"
mv config/system_prompt.md prompts/system_prompt.md 2>/dev/null || echo "  ⚠️  Already moved or doesn't exist"

# 2. Create plugin directories and move adapters
echo "📦 Restructuring plugins..."

# Notes plugin
mkdir -p src/plugins/notes
mv src/plugins/notes-adapter.mjs src/plugins/notes/notes-adapter.mjs 2>/dev/null || echo "  ⚠️  notes-adapter already moved"

# OpenHAB plugin
mkdir -p src/plugins/openhab
mv src/plugins/openhab-adapter.mjs src/plugins/openhab/openhab-adapter.mjs 2>/dev/null || echo "  ⚠️  openhab-adapter already moved"

# OpenWrt plugin
mkdir -p src/plugins/openwrt
mv src/plugins/openwrt-adapter.mjs src/plugins/openwrt/openwrt-adapter.mjs 2>/dev/null || echo "  ⚠️  openwrt-adapter already moved"
mv src/plugins/openwrt-adapter.md src/plugins/openwrt/openwrt-adapter.md 2>/dev/null || echo "  ⚠️  openwrt-adapter.md already moved"
mv src/plugins/README-openwrt.md src/plugins/openwrt/README.md 2>/dev/null || echo "  ⚠️  README-openwrt already moved"

# Kidsweb plugin
mkdir -p src/plugins/kidsweb
mv src/plugins/kidsweb-adapter.mjs src/plugins/kidsweb/kidsweb-adapter.mjs 2>/dev/null || echo "  ⚠️  kidsweb-adapter already moved"

# 3. Rename documentation files
echo "📝 Renaming documentation files..."
mv FINAL_ARCHITECTURE.md ARCHITECTURE.md 2>/dev/null || echo "  ⚠️  ARCHITECTURE.md already renamed"

# 4. Add vecdb to .gitignore if not present
echo "🗑️  Adding vecdb/ to .gitignore..."
if ! grep -q "^vecdb/" .gitignore 2>/dev/null; then
  echo -e "\n# Vector DB cache (auto-generated)\nvecdb/" >> .gitignore
  echo "  ✅ Added vecdb/ to .gitignore"
else
  echo "  ⚠️  vecdb/ already in .gitignore"
fi

# 5. Remove obsolete files
echo "🧹 Removing obsolete files..."
rm -f REFACTORING_SUMMARY.md 2>/dev/null && echo "  ✅ Removed REFACTORING_SUMMARY.md" || echo "  ⚠️  Already removed"

echo "✅ Restructuring complete!"
echo ""
echo "⚠️  Next steps:"
echo "  1. Update import paths in dispatcher.mjs"
echo "  2. Update Dockerfile"
echo "  3. Test server restart"
echo "  4. Update CHANGELOG.md"
