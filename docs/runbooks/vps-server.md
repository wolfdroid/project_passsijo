# Runbook: the demo server on a VPS

One rented Ubuntu server runs everything: Caddy (HTTPS and the web pages), the API, the worker, Oracle Free, the virus scanner and a closed test mailbox. The files are in `infra/vps/`. They add to `infra/aws/compose.yml`, so both servers run the same parts. Why: [decision 0009](../decisions/0009-production-topology-open.md).

**For a demo with virtual money only.** Oracle Free gets no security patches. Once real e-mail is on, anybody can register: tell people to use nothing but an e-mail address, and delete the server after the demo.

## 1. What it needs

| Part | Choice |
| --- | --- |
| Server | x86-64, 2 CPUs, 8 GB memory, 60 GB disk or more, Ubuntu 24.04 or newer, without a control panel |
| Name | A domain name with an A record to the server. The provider's own name for the server works too |
| Access | Your public SSH key in `/root/.ssh/authorized_keys` |

Reachable from outside: 22 (SSH, by key only), 80 and 443. The mailbox answers on the server itself only, and the database has no port at all.

**Some office and campus networks block SSH.** If `ssh` gives no answer, try a phone hotspot.

## 2. Set up a new server, once

```bash
git clone https://github.com/wolfdroid/project_passsijo.git /opt/bions
bash /opt/bions/infra/vps/setup.sh <the name people open, without https>
```

It installs the updates and Docker, closes the firewall and the sign-in by password, makes new passwords, builds the database and the site, and plans a backup every night. Expected at the end: `The database is ready.` and `Ready: https://…`.

The passwords of the demo users and of the database owner are in `/root/bions-passwords.txt`. Put them in a password manager, then delete the file.

**If it stops halfway,** on a new server only, because this deletes the database: load the settings (section 3), `docker compose down`, then `rm -r /etc/bions /srv/bions` and run `setup.sh` again.

**Before you share the address:**

1. **Switch on real e-mail and the AI assistant,** see [below](#real-e-mail-and-the-ai-assistant). Without it nobody outside the team can finish a sign-up.

2. **Sign in as `sim.admin`** and read the code in the mailbox (section 3).
3. **Read and approve the terms:** Kontrol Simulasi → "Ketentuan dan privasi" → "Setujui teks ini". Until an ADMIN does this, no new customer can open an account. Approving cannot be undone.
4. **Run the acceptance checks** from your own computer, in the project folder, while the mailbox is forwarded. Expected: all pass. They leave two test customers (`uji.…`) behind.

   ```bash
   ACCEPTANCE_TEST_HOST=<name> npm --prefix backend run test:acceptance -- https://<name>
   ```

## 3. Daily use

**The mailbox with the sign-in codes.** Run this on your own computer, leave it open, and open `http://localhost:8025`. It holds the codes of the demo users, staff included, and of everybody while real e-mail is off. So whoever can open it can sign in as them.

```bash
ssh -i <your key> -N -L 8025:127.0.0.1:8025 root@<name>
```

If your computer already uses 8025 for its own mailbox, write `-L 8026:127.0.0.1:8025` and open port 8026.

On the server, first load the settings. Every `docker compose` command needs them:

```bash
set -a; . /etc/bions/release.env; set +a
```

| To | Do |
| --- | --- |
| See if it runs | `docker compose ps` |
| Read the logs | `docker compose logs --since 1h api worker` |
| Check the data | `docker compose run --rm setup scripts/check-data.js` |
| Restart | `docker compose restart api worker`. After a reboot everything starts by itself |
| Stop the site | `docker compose stop` |

**What is off:** push notifications. Nobody is warned when the server or the worker stops.

### Real e-mail and the AI assistant

Both are off until you enter your own keys. You need:

| For | Get |
| --- | --- |
| E-mail | A mail account that may send through SMTP. With Gmail: switch on 2-Step Verification, then make an [app password](https://myaccount.google.com/apppasswords). Gmail allows about 500 messages a day |
| AI assistant | A [Gemini API key](https://aistudio.google.com/apikey). On the free tier Google uses the questions to improve its products; use a paid key for real customers, and set a budget at Google |

```bash
ssh -t -i <your key> root@<name> bash /opt/bions/infra/vps/set-keys.sh
```

It asks for the keys, sends you a test message, tries the AI key, and only then starts the site with them. A wrong key changes nothing. Press Enter to leave a part as it is; run it again to replace a key. The keys are in `/etc/bions/app.env`, which only root can read.

- **Demo users** (`sim.…`) and test customers have made-up `@example.com` addresses. Their codes stay in the closed mailbox above.
- **The AI assistant** answers 20 questions a day for one user and 300 for all together. To change that, add `EDUCATION_TOTAL_DAILY_LIMIT=…` to `/etc/bions/app.env` and run `release.sh`. An ADMIN can switch it off at once in the staff console.
- **Its lessons** are the files in `backend/education-content/`, 234 lessons since 28 December 2026, and all of them go along with every question: about 29,000 tokens. The free plan of Google allowed 15 calls and 250,000 tokens a minute on that day, so about 7 questions a minute for the whole site. When Google is busy the server tries again twice; after that the user is asked to try later.
- **The model** is `GEMINI_MODEL` in the same file. On 28 December 2026 the default, `gemini-helium`, was overloaded at Google (503 or no answer in 25 seconds), so this server uses `gemini-3.5-flash-lite`. It was tried with a few questions only, not with the full evaluation. To go back, delete the line, load the settings (above) and run `docker compose up -d`.
- **To take a key away,** delete its line in `/etc/bions/app.env` (for e-mail put `SMTP_HOST=mailpit` and `SMTP_PORT=1025` back and delete the other `SMTP_…` lines), and run `release.sh`. Then delete the key at Google.

### Put a new version on

```bash
bash /opt/bions/infra/vps/backup.sh
git -C /opt/bions pull --ff-only
bash /opt/bions/infra/vps/release.sh
```

**To go back,** `git -C /opt/bions checkout <earlier commit>` and `release.sh` again. Both work only when the two versions use the same database definition. A change of a table needs a new database, as in section 2 ([0001](../decisions/0001-schema-generator-not-flyway.md)).

### Use another name

Point the new name to the server, change `SITE_ADDRESS` and `SITE_ORIGIN` in `/etc/bions/release.env`, load the settings again, and run `docker compose up -d`. Caddy fetches the certificate by itself. Everybody has to sign in again.

## 4. Backup and restore

Every night at 02:30 (Jakarta) `backup.sh` copies the database and the private files to `/srv/bions/backups`. The site is away for a minute or two. The last 7 stay. They are on the server's own disk, so keep the weekly backup of the provider on as well. `journalctl -t bions-backup` shows how the last ones went.

To put a copy back, with the settings loaded:

```bash
docker compose down
mv /srv/bions/oracle /srv/bions/oracle.old && mv /srv/bions/private-files /srv/bions/private-files.old
tar -C /srv/bions --numeric-owner -xzf /srv/bions/backups/<copy>.tar.gz
docker compose up -d --wait
docker compose run --rm setup scripts/check-data.js
```

A copy also brings back sessions that were ended since then; end them with step 5 of [the AWS runbook](aws-server.md#restore). When all is well, delete the two `.old` folders.

## 5. After the demo

Save what you want to keep, then delete the server at the provider and switch off automatic renewal, of the domain too.
