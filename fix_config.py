#!/usr/bin/env python3
import re

with open('config/assistant.yaml', 'r') as f:
    content = f.read()

# Replace admin members_from with multi-line format including actor rule
old_pattern = r'members_from: \["header\.X-User-ID in admins_list", "cookie\.user_id in admins_list"\]'
new_text = '''members_from:
        - "header.X-User-ID in admins_list"
        - "cookie.user_id in admins_list"
        - "actor in admins_list"'''

content = re.sub(old_pattern, new_text, content)

with open('config/assistant.yaml', 'w') as f:
    f.write(content)

print("✅ Config fixed - added 'actor in admins_list' rule")
