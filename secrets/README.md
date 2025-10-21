# Secrets Directory

**⚠️ WARNING: This directory contains sensitive credentials and MUST NOT be committed to git.**

## Structure

```
secrets/
└── instances/
    ├── kidsweb_ssh_key      # SSH private key for kidsweb router
    ├── standardweb_ssh_key  # SSH private key for standardweb router
    └── ...
```

## Setup

1. Place SSH private keys in `secrets/instances/`
2. Ensure correct permissions: `chmod 600 secrets/instances/*_ssh_key`
3. Update `config/instances/*.yaml` with correct `key_path` references

## Security

- ✅ This directory is listed in `.gitignore`
- ✅ Only `.gitkeep` and `README.md` are tracked by git
- ❌ Never commit actual SSH keys or credentials
