# Security

For a suspected vulnerability, use [GitHub's private reporting form](https://github.com/ubiratanfilho/memoraize-oss/security/advisories/new).
Include the affected version, impact and a minimal reproduction using a
local installation and fictional data. Do not post sensitive details in
a public issue or pull request. This project is maintained as time permits.

Keep invitations, API keys, cookies, database URLs, backups and private
notes out of reports. Redact screenshots and logs. If you expose a
credential, revoke it at its provider and replace it in your installation.
Changing `APP_SECRET` affects access to stored provider credentials.
Read the [recovery notes](docs/setup.md#production-operations) first.

The Docker quick start binds to the local computer. For remote access, use
HTTPS, a separate database and fresh secrets. Never put credentials in
client-side code or grant untrusted builds access to production data.
