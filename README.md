# FFXIV Lodestone → Discord

Posts new patch notes, in-game events and major announcements from the EU Lodestone
Topics feed into a Discord channel. PvP, livestream shows, merch, Mog Station items and
real-world events are filtered out. Checks every 15 minutes. Runs free on GitHub Actions
(the repo must be **public**; standard runners on public repos don't use any minutes).

## Setup (about 5 minutes)

1. **Discord webhook**: in your server, open the channel's settings → Integrations →
   Webhooks → New Webhook → Copy Webhook URL.
2. **Create a public GitHub repo** and upload `bot.mjs` and `.github/workflows/lodestone.yml`
   (keep that folder path exactly).
3. **Add the secret**: repo Settings → Secrets and variables → Actions → New repository
   secret. Name it `DISCORD_WEBHOOK_URL` and paste the webhook URL. Secrets stay hidden
   even in a public repo.
4. **Allow the bot to commit**: Settings → Actions → General → Workflow permissions →
   "Read and write permissions" → Save.
5. **First run**: Actions tab → "Lodestone to Discord" → Run workflow. The first run only
   records what's already on the Lodestone (so your channel isn't flooded with old posts)
   and commits a `seen.json` file. After that, anything new gets posted.

## Changing what gets posted

Edit the `EXCLUDE` list near the top of `bot.mjs`. Any Topics post whose title contains one
of those words is skipped; everything else is posted. To see what the filter would do with
the current feed without posting anything, run `node bot.mjs --dry-run` (Node 18+).

Other options in `bot.mjs`: swap `eu.` for `na.` in `FEED_URL` for NA times, and change
`color` or `username` in `postToDiscord` to restyle the posts.

## Good to know

- GitHub can start scheduled runs 10–30 minutes late when it's busy.
- GitHub turns off schedules in repos with no activity for 60 days. The bot commits
  `seen.json` whenever the Lodestone posts anything (several times a week), so this
  shouldn't happen. If it ever does, GitHub emails you and one click re-enables it.
- If Discord is down, the run fails and the post is retried on the next run.
